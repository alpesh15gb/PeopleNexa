import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";
import { legacyLocationManagerGrants, legacyLocationManagerRoleKey, managerEmployeeGrants, workspaceGrants } from "../prisma/workspace-grants.ts";
import { legacyDestinationDatabase, legacyTargetId } from "./legacy-target.mjs";
import { verify } from "./verify-export.mjs";

const batchSize = 500;
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const employmentTypes = new Map([
  ["full time", "FULL_TIME"], ["part time", "PART_TIME"], ["contract", "CONTRACT"],
  ["contractual", "CONTRACT"], ["contractor", "CONTRACT"], ["intern", "INTERN"], ["internship", "INTERN"],
]);
const organizationKinds = { department: "DEPARTMENT", branch: "LOCATION", location: "LOCATION", designation: "JOB_TITLE" };
const roleDefinitions = {
  ADMIN: {
    name: "Administrator",
    description: "Manages employee records, access and workspace settings.",
    grants: [
      ["employee", "read", "ALL"], ["employee", "write", "ALL"], ["employee", "private", "ALL"],
      ["role", "manage", "ALL"], ["audit", "read", "ALL"], ...workspaceGrants.ADMIN,
    ],
  },
  EMPLOYEE: {
    name: "Employee",
    description: "Views their own profile and accesses self-service workflows.",
    grants: [["employee", "read", "SELF"], ["employee", "private", "SELF"], ...workspaceGrants.EMPLOYEE],
  },
  MANAGER: {
    name: "Manager",
    description: "Views their own profile and the profiles of their direct reports.",
    grants: [...managerEmployeeGrants, ...workspaceGrants.MANAGER],
  },
  [legacyLocationManagerRoleKey]: {
    name: "Location manager",
    description: "Reviews employees and attendance within the assigned legacy location.",
    grants: legacyLocationManagerGrants,
  },
};
const sourceRoles = new Map([["admin", "ADMIN"], ["employee", "EMPLOYEE"], ["location_manager", legacyLocationManagerRoleKey]]);
const sourceKey = (tenant, id) => JSON.stringify([tenant, id]);
const normalizedName = (name) => name.normalize("NFKC").trim().toLocaleLowerCase("en");
const dateOnly = (value) => value ? new Date(`${value}T00:00:00.000Z`) : null;
const time = (value) => value ? new Date(value) : null;

class ImportError extends Error {}

function checkedTime(value) {
  const parsed = typeof value === "string" && time(value);
  if (!parsed || !Number.isFinite(parsed.valueOf())) throw new ImportError("A required source timestamp was invalid.");
  return parsed;
}

function sourceRecord(kind, source, targetId, data = source) {
  const tenantSourceId = kind === "tenant" ? source.sourceId : source.tenantSourceId;
  return {
    id: legacyTargetId("crosswalk", tenantSourceId, sourceKey(kind, source.sourceId)),
    tenantId: legacyTargetId("tenant", tenantSourceId, tenantSourceId),
    kind,
    sourceId: source.sourceId,
    targetId,
    data,
  };
}

async function createBatches(model, data) {
  for (let start = 0; start < data.length; start += batchSize) {
    await model.createMany({ data: data.slice(start, start + batchSize) });
  }
}

function activeRole(identity, employee, hasLocation) {
  if (!identity.sourceEligible) return null;
  const role = sourceRoles.get(identity.role);
  if (!role || (role === legacyLocationManagerRoleKey && !hasLocation)) return null;
  if (role === "EMPLOYEE" && employee.loginOnly) return null;
  if (employee.status !== "active") return null;
  const email = identity.workEmail?.trim().toLowerCase();
  if (!identity.sourceEmailLoginAvailable || !email || email.length > 254 || !emailPattern.test(email)) return null;
  return { role, email };
}

async function loadCore(tx, core, canHoldEligible) {
  const tenantIdFor = (sourceId) => legacyTargetId("tenant", sourceId, sourceId);
  const tenantById = new Map(core.tenant.map((row) => [row.sourceId, row]));
  const index = (kind) => new Map(core[kind].map((row) => [sourceKey(row.tenantSourceId, row.sourceId), row]));
  const branchByKey = index("branch");
  const locationByKey = index("location");
  const departmentByKey = index("department");
  const employeeByKey = index("employee");
  const organization = new Map();
  const crosswalk = [];
  const tenants = [];
  const settings = [];
  for (const row of core.tenant) {
    const id = tenantIdFor(row.sourceId);
    if (typeof row.name !== "string" || !row.name.trim() || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(row.slug)
        || typeof row.workspaceTimeZone !== "string") {
      throw new ImportError("A tenant name, slug or timezone could not be imported.");
    }
    tenants.push({ id, slug: row.slug, name: row.displayName || row.name });
    settings.push({
      tenantId: id, legalName: row.legalName, contactEmail: row.contactEmail,
      timeZone: row.workspaceTimeZone, updatedAt: checkedTime(row.updatedAt),
    });
    crosswalk.push(sourceRecord("tenant", row, id));
  }
  if (!tenants.length) throw new ImportError("The snapshot contained no workspaces.");

  for (const kind of ["license", "tenantModule"]) {
    for (const row of core[kind]) crosswalk.push(sourceRecord(kind, row, null));
  }
  for (const [kind, targetKind] of Object.entries(organizationKinds)) {
    for (const row of core[kind]) {
      if (typeof row.name !== "string" || !row.name.trim()) throw new ImportError("An organization entry name was missing.");
      const name = row.name.trim();
      const normalized = normalizedName(name);
      if (!normalized) throw new ImportError("An organization entry name was invalid.");
      const tenantId = tenantIdFor(row.tenantSourceId);
      const key = JSON.stringify([tenantId, targetKind, normalized]);
      const existing = organization.get(key);
      const id = existing?.id ?? legacyTargetId("organization", row.tenantSourceId, sourceKey(targetKind, normalized));
      const archivedAt = row.isActive === false ? checkedTime(row.updatedAt) : null;
      if (!existing) organization.set(key, { id, tenantId, kind: targetKind, name, normalizedName: normalized, archivedAt });
      else if (!archivedAt) existing.archivedAt = null;
      crosswalk.push(sourceRecord(kind, row, id));
    }
  }

  const employees = [];
  const assignments = [];
  const managers = [];
  for (const row of core.employee) {
    if ([row.firstName, row.lastName].some((part) => typeof part !== "string")) {
      throw new ImportError("An employee name was invalid.");
    }
    const tenantId = tenantIdFor(row.tenantSourceId);
    const id = legacyTargetId("employee", row.tenantSourceId, row.sourceId);
    const branch = branchByKey.get(sourceKey(row.tenantSourceId, row.branchSourceId));
    const region = locationByKey.get(sourceKey(row.tenantSourceId, row.locationSourceId));
    const department = departmentByKey.get(sourceKey(row.tenantSourceId, row.departmentSourceId));
    const workEmail = row.workEmail?.trim().toLowerCase() || null;
    const recognizedTypes = new Set([row.employmentMode, row.natureOfEmployment]
      .filter((value) => typeof value === "string")
      .map((value) => normalizedName(value).replace(/[\s_-]+/g, " "))
      .map((value) => employmentTypes.get(value)).filter(Boolean));
    employees.push({
      id, tenantId, employeeNumber: row.employeeNumber, firstName: row.firstName, lastName: row.lastName,
      workEmail, personalEmail: row.personalEmail, phone: row.phone,
      department: department?.name.trim() ?? "Unassigned", jobTitle: row.position ?? "Unassigned",
      location: branch?.name.trim() ?? region?.name.trim() ?? "Unassigned",
      employmentType: recognizedTypes.size === 1 ? [...recognizedTypes][0] : null,
      status: row.status === "active" ? "ACTIVE" : row.status === "on_leave" ? "ON_LEAVE" : "INACTIVE",
      startDate: dateOnly(row.joiningDate), createdAt: checkedTime(row.createdAt), updatedAt: checkedTime(row.updatedAt),
    });
    if (row.managerSourceId) managers.push({
      id, managerId: legacyTargetId("employee", row.tenantSourceId, row.managerSourceId),
    });
    assignments.push({
      employeeId: id, tenantId, branchSourceId: row.branchSourceId, assignedLocationSourceId: row.locationSourceId,
      effectiveLocationSourceId: row.branchSourceId ? (branch?.locationSourceId ?? null) : row.locationSourceId,
      loginOnly: row.loginOnly,
    });
    const { workEmail: _email, personalEmail: _personal, phone: _phone, ...metadata } = row;
    crosswalk.push(sourceRecord("employee", row, id, metadata));
  }

  const roleKeysByTenant = new Map(core.tenant.map((row) => [row.sourceId, new Set(["ADMIN", "EMPLOYEE", "MANAGER"])]));
  const admins = new Set();
  const users = [];
  const memberships = [];
  let eligibleIdentitiesHeld = 0;
  for (const row of core.identity) {
    const employee = employeeByKey.get(sourceKey(row.tenantSourceId, row.sourceId));
    if (!employee) throw new ImportError("An identity did not have a tenant-matched employee.");
    const { passwordHash, workEmail: _email, ...metadata } = row;
    const matched = activeRole(row, employee, locationByKey.has(sourceKey(row.tenantSourceId, row.locationSourceId)));
    if (!matched) {
      if (row.sourceEligible) eligibleIdentitiesHeld++;
      crosswalk.push(sourceRecord("identity", row, null, { ...metadata, importState: "held" }));
      continue;
    }
    const { role, email } = matched;
    const tenantId = tenantIdFor(row.tenantSourceId);
    const id = legacyTargetId("user", row.tenantSourceId, row.sourceId);
    const employeeId = legacyTargetId("employee", row.tenantSourceId, row.sourceId);
    roleKeysByTenant.get(row.tenantSourceId).add(role);
    if (role === "ADMIN") admins.add(row.tenantSourceId);
    users.push({
      id, email, passwordHash, mustChangePassword: row.mustChangePassword, legacyLoginDisabled: false,
      name: employee.fullName || [employee.firstName, employee.lastName].filter(Boolean).join(" ") || employee.employeeNumber,
    });
    memberships.push({
      id: legacyTargetId("membership", row.tenantSourceId, row.sourceId), tenantId, employeeId, userId: id,
      roleId: legacyTargetId("role", row.tenantSourceId, role),
    });
    crosswalk.push(sourceRecord("identity", row, id, { ...metadata, importState: "active" }));
  }
  const workspacesWithoutAdmin = [...tenantById.values()].filter((row) => row.status === "active" && !admins.has(row.sourceId)).length;
  if (!canHoldEligible && (eligibleIdentitiesHeld || workspacesWithoutAdmin)) {
    throw new ImportError(`Cutover would hold ${eligibleIdentitiesHeld} eligible accounts or leave ${workspacesWithoutAdmin} active workspaces without an administrator.`);
  }

  const roles = [];
  const grants = [];
  for (const [sourceId, keys] of roleKeysByTenant) {
    const tenantId = tenantIdFor(sourceId);
    for (const key of keys) {
      const definition = roleDefinitions[key];
      if (!definition.grants?.length) throw new ImportError("A mapped destination role had no reviewed permissions.");
      const roleId = legacyTargetId("role", sourceId, key);
      roles.push({ id: roleId, tenantId, key, name: definition.name, description: definition.description });
      for (const [resource, action, scope] of definition.grants) {
        grants.push({ roleId, tenantId, resource, action, scope });
      }
    }
  }

  await createBatches(tx.tenant, tenants);
  await createBatches(tx.organizationSettings, settings);
  await createBatches(tx.organizationEntry, [...organization.values()]);
  await createBatches(tx.employee, employees);
  await createBatches(tx.legacyEmployeeAssignment, assignments);
  for (let start = 0; start < managers.length; start += batchSize) {
    const updates = JSON.stringify(managers.slice(start, start + batchSize));
    await tx.$executeRaw`
      UPDATE "Employee" AS employee SET "managerId" = link."managerId"
      FROM jsonb_to_recordset(${updates}::jsonb) AS link("id" uuid, "managerId" uuid)
      WHERE employee.id = link.id`;
  }
  await createBatches(tx.role, roles);
  await createBatches(tx.roleGrant, grants);
  await createBatches(tx.user, users);
  await createBatches(tx.membership, memberships);
  await createBatches(tx.legacySourceRecord, crosswalk);
  return {
    workspaces: tenants.length, employees: employees.length, organizationEntries: organization.size,
    accounts: users.length, sourceIdentitiesHeld: core.identity.length - users.length - eligibleIdentitiesHeld,
    eligibleIdentitiesHeld, workspacesWithoutAdmin, crosswalkRecords: crosswalk.length,
  };
}

function attendanceRecord(row) {
  return {
    id: legacyTargetId("attendanceDay", row.tenantSourceId, row.sourceId),
    tenantId: legacyTargetId("tenant", row.tenantSourceId, row.tenantSourceId),
    employeeId: legacyTargetId("employee", row.tenantSourceId, row.employeeSourceId),
    sourceId: row.sourceId, date: dateOnly(row.date), clockIn: time(row.clockIn), clockOut: time(row.clockOut),
    workedMinutes: row.workedMinutes, lateMinutes: row.lateMinutes, overtimeMinutes: row.overtimeMinutes,
    status: row.status, finalized: row.finalized, reviewStatus: row.reviewStatus,
    source: "legacy", sourceUpdatedAt: checkedTime(row.updatedAt),
  };
}

async function importSnapshot(tx, expectedDatabase, input, canHoldEligible) {
  const [guard] = await tx.$queryRaw`SELECT current_database() AS name, pg_try_advisory_xact_lock(1745964307, 1280497010) AS locked`;
  if (guard?.name !== expectedDatabase || !guard.locked) {
    throw new ImportError("The destination guard failed or another import already holds the database lock.");
  }
  if (await tx.tenant.count() || await tx.user.count() || await tx.legacySourceRecord.count()) {
    throw new ImportError("The destination already contains workspace or account data.");
  }
  const core = Object.fromEntries(["tenant", "license", "tenantModule", "location", "branch", "department", "designation", "employee", "identity"]
    .map((kind) => [kind, []]));
  let batch = [];
  let loaded;
  async function flush() {
    if (!loaded) loaded = await loadCore(tx, core, canHoldEligible);
    if (batch.length) {
      await tx.legacyAttendanceDay.createMany({ data: batch });
      batch = [];
    }
  }
  const result = await verify(input, async (kind, data) => {
    if (kind !== "attendanceDay") core[kind].push(data);
    else {
      batch.push(attendanceRecord(data));
      if (batch.length >= batchSize) await flush();
    }
  });
  const permittedHolds = canHoldEligible ? ["roleMappingNeeded", "loginNeedsEmailMapping"] : [];
  const blockers = Object.keys(result.blockers).filter((key) => !permittedHolds.includes(key));
  if (blockers.length) throw new ImportError(`Export validation did not pass (${blockers.join(", ")}).`);
  await flush();
  if (await tx.tenant.count() !== loaded.workspaces || await tx.employee.count() !== loaded.employees
      || await tx.legacyEmployeeAssignment.count() !== loaded.employees || await tx.user.count() !== loaded.accounts
      || await tx.membership.count() !== loaded.accounts || await tx.legacySourceRecord.count() !== loaded.crosswalkRecords
      || await tx.legacyAttendanceDay.count() !== result.counts.attendanceDay) {
    throw new ImportError("The resulting workspace, account or attendance counts did not match the snapshot.");
  }
  return { imported: { ...loaded, attendanceDays: result.counts.attendanceDay }, ...result };
}

const [mode, ...extraArgs] = process.argv.slice(2);
const connectionString = process.env.LEGACY_TARGET_DATABASE_URL;
const database = legacyDestinationDatabase(mode, connectionString);
if (!database || extraArgs.length || process.stdin.isTTY) {
  console.error("Pass --rehearsal or --cutover, its matching LEGACY_TARGET_DATABASE_URL, and the private export via stdin.");
  process.exitCode = 1;
} else {
  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString }) });
  try {
    const result = await prisma.$transaction((tx) => importSnapshot(tx, database, process.stdin, mode === "--rehearsal"),
      { maxWait: 15_000, timeout: 900_000 });
    console.log(JSON.stringify(result, null, 2));
  } catch (error) {
    console.error(error instanceof ImportError ? error.message : "Core import failed. The transaction was rolled back.");
    process.exitCode = 1;
  } finally {
    await prisma.$disconnect();
  }
}
