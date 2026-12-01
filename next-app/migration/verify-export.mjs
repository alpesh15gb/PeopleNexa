import { createInterface } from "node:readline";
import { legacyPunchSpanMinutes } from "../src/modules/legacy-attendance/normalization.ts";

const kinds = [
  "tenant", "license", "tenantModule", "location", "branch", "department",
  "designation", "employee", "identity", "attendanceDay",
];
const excluded = new Set(["payslip", "document"]);
const outsideRequired = [
  ...excluded, "shift", "punch", "deviceLog", "ebioDelivery", "leaveRequest",
  "leaveBalanceEntry", "payrollRun", "employeeBankAccount",
];
const scopedKinds = new Set(["location", "branch", "department", "employee"]);
const bcrypt = /^\$2[aby]\$(0[4-9]|1[0-2])\$[./A-Za-z0-9]{53}$/;
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const sourceKey = (tenant, id) => JSON.stringify([tenant, id]);
const object = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const identifier = (value) => typeof value === "string" && value.length > 0 && value.length <= 254;
const count = (value) => Number.isSafeInteger(value) && value >= 0;
const isInstant = (value) => typeof value === "string"
  && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|\+00:00)$/.test(value)
  && Number.isFinite(Date.parse(value));
const isDate = (value) => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)
  && isInstant(`${value}T00:00:00Z`) && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
const requireFormat = (condition) => {
  if (!condition) throw new Error("Invalid export structure or field");
};

export async function verify(input, onRecord = () => {}) {
  const lines = createInterface({ input, crlfDelay: Infinity });
  const counts = Object.fromEntries(kinds.map((kind) => [kind, 0]));
  const tenants = new Set();
  const slugs = new Set();
  const records = new Map([...scopedKinds].map((kind) => [kind, new Map()]));
  const employees = records.get("employee");
  const seenIds = new Map(kinds.map((kind) => [kind, new Set()]));
  const employeeNumbers = new Set();
  const workEmails = new Set();
  const eligibleEmails = new Map();
  const loginRoles = new Map();
  const holds = new Map();
  const review = new Map();
  const blockers = new Map();
  const increment = (group, key) => group.set(key, (group.get(key) ?? 0) + 1);
  const reference = (kind, tenant, id) => records.get(kind).has(sourceKey(tenant, id));
  const checkLink = (kind, tenant, id, label) => {
    requireFormat(id === null || identifier(id));
    if (id !== null && !reference(kind, tenant, id)) increment(blockers, label);
  };
  let started = false;
  let outside;
  let previousKind = -1;

  for await (const line of lines) {
    requireFormat(!outside && line.length > 0 && line.length <= 256 * 1024);
    const entry = JSON.parse(line);
    requireFormat(object(entry) && object(entry.data));
    const { kind, data } = entry;
    if (!started) {
      requireFormat(kind === "manifest" && data.version === 1 && data.source === "legacy_snapshot"
        && data.commit === "21b10d1" && isInstant(data.exportedAt));
      started = true;
      continue;
    }
    if (kind === "summary") {
      requireFormat(data.version === 1 && object(data.counts) && object(data.outsideProjection)
        && Object.keys(data.counts).length === kinds.length && kinds.every((item) => counts[item] === data.counts[item])
        && outsideRequired.every((item) => Object.hasOwn(data.outsideProjection, item))
        && Object.entries(data.outsideProjection).every(([key, value]) => /^[A-Za-z][A-Za-z0-9]*$/.test(key) && count(value)));
      outside = data.outsideProjection;
      continue;
    }
    if (typeof kind !== "string") requireFormat(false);
    const kindIndex = kinds.indexOf(kind);
    requireFormat(kindIndex >= 0 && kindIndex >= previousKind && identifier(data.sourceId));
    previousKind = kindIndex;
    const ids = seenIds.get(kind);
    requireFormat(!ids.has(data.sourceId));
    ids.add(data.sourceId);
    counts[kind]++;

    if (kind === "tenant") {
      requireFormat(identifier(data.slug) && identifier(data.status));
      tenants.add(data.sourceId);
      const normalizedSlug = data.slug.trim().toLowerCase();
      if (slugs.has(normalizedSlug)) increment(blockers, "duplicateWorkspaceSlug");
      slugs.add(normalizedSlug);
      await onRecord(kind, data);
      continue;
    }
    const tenant = data.tenantSourceId;
    requireFormat(identifier(tenant));
    if (!tenants.has(tenant)) increment(blockers, "missingWorkspace");
    const key = sourceKey(tenant, data.sourceId);
    if (kind === "branch") checkLink("location", tenant, data.locationSourceId, "branchLocationReference");
    if (scopedKinds.has(kind) && kind !== "employee") records.get(kind).set(key, true);

    if (kind === "employee") {
      requireFormat(identifier(data.employeeNumber) && identifier(data.status)
        && (data.workEmail === null || typeof data.workEmail === "string")
        && (data.joiningDate === null || isDate(data.joiningDate))
        && typeof data.loginOnly === "boolean" && (data.managerSourceId === null || identifier(data.managerSourceId)));
      const email = data.workEmail?.trim().toLowerCase() || null;
      employees.set(key, {
        number: data.employeeNumber, workEmail: data.workEmail, status: data.status, loginOnly: data.loginOnly,
        manager: data.managerSourceId ? sourceKey(tenant, data.managerSourceId) : null,
        branch: data.branchSourceId, location: data.locationSourceId,
      });
      checkLink("branch", tenant, data.branchSourceId, "employeeBranchReference");
      checkLink("location", tenant, data.locationSourceId, "employeeLocationReference");
      checkLink("department", tenant, data.departmentSourceId, "employeeDepartmentReference");
      const normalizedNumber = data.employeeNumber.trim().toUpperCase();
      const numberKey = sourceKey(tenant, normalizedNumber);
      if (employeeNumbers.has(numberKey)) increment(blockers, "duplicateEmployeeNumber");
      employeeNumbers.add(numberKey);
      if (!/^[A-Z0-9][A-Z0-9_-]{0,29}$/.test(normalizedNumber)) increment(review, "nonstandardEmployeeNumber");
      if (!email) increment(review, "employeeMissingWorkEmail");
      else {
        const emailKey = sourceKey(tenant, email);
        if (workEmails.has(emailKey)) increment(blockers, "duplicateEmployeeWorkEmail");
        workEmails.add(emailKey);
        if (email.length > 254 || !emailPattern.test(email)) increment(review, "employeeNonstandardWorkEmail");
      }
      if (!data.joiningDate) increment(review, "employeeMissingStartDate");
      if (!data.departmentSourceId) increment(review, "employeeMissingDepartment");
      if (!data.branchSourceId && !data.locationSourceId) increment(review, "employeeMissingLocation");
    }

    if (kind === "identity") {
      const employee = employees.get(key);
      requireFormat(identifier(data.role) && Array.isArray(data.sourceHoldReasons)
        && data.sourceHoldReasons.every((reason) => typeof reason === "string" && /^[a-z-]{1,80}$/.test(reason))
        && typeof data.sourceEligible === "boolean" && typeof data.mustChangePassword === "boolean"
        && data.sourceEligible === (data.sourceHoldReasons.length === 0)
        && ["bcrypt", "unsupported"].includes(data.hashFormat)
        && (data.sourceEligible ? data.hashFormat === "bcrypt" && typeof data.passwordHash === "string" && bcrypt.test(data.passwordHash)
          : data.passwordHash === null));
      if (!employee || employee.number !== data.employeeNumber || employee.workEmail !== data.workEmail
        || employee.status !== data.status || employee.loginOnly !== data.loginOnly
        || employee.branch !== data.branchSourceId || employee.location !== data.locationSourceId) {
        increment(blockers, "identityEmployeeMismatch");
      }
      for (const reason of new Set(data.sourceHoldReasons)) increment(holds, reason);
      if (!data.sourceEligible) {
        await onRecord(kind, data);
        continue;
      }
      const role = ["admin", "employee", "branch_manager", "location_manager"].includes(data.role) ? data.role : "other";
      increment(loginRoles, role);
      if (!["admin", "employee", "location_manager"].includes(role)) increment(blockers, "roleMappingNeeded");
      if (data.mustChangePassword) increment(review, "loginRequiresPasswordChange");
      const email = typeof data.workEmail === "string" ? data.workEmail.trim().toLowerCase() : "";
      if (!data.sourceEmailLoginAvailable || email.length > 254 || !emailPattern.test(email)) {
        increment(blockers, "loginNeedsEmailMapping");
      } else {
        increment(eligibleEmails, email);
      }
    }

    if (kind === "attendanceDay") {
      requireFormat(identifier(data.employeeSourceId) && isDate(data.date)
        && (data.clockIn === null || isInstant(data.clockIn)) && (data.clockOut === null || isInstant(data.clockOut))
        && (data.reviewStatus === null || typeof data.reviewStatus === "string")
        && typeof data.status === "string" && typeof data.finalized === "boolean"
        && [data.workedMinutes, data.lateMinutes, data.overtimeMinutes].every((minutes) => minutes === null || count(minutes)));
      if (!reference("employee", tenant, data.employeeSourceId)) increment(blockers, "attendanceEmployeeReference");
      checkLink("branch", tenant, data.branchSourceId, "attendanceBranchReference");
      const clockIn = data.clockIn === null ? null : new Date(data.clockIn);
      const clockOut = data.clockOut === null ? null : new Date(data.clockOut);
      const minutes = legacyPunchSpanMinutes(clockIn, clockOut, data.reviewStatus);
      if (minutes !== data.workedMinutes) increment(blockers, "attendanceMinutesMismatch");
      if (minutes === null && (clockIn || clockOut || data.reviewStatus)) increment(review, "attendanceNeedsReview");
    }
    await onRecord(kind, data);
  }

  requireFormat(started && outside !== undefined);
  for (const matches of eligibleEmails.values()) {
    if (matches > 1) blockers.set("loginDuplicateEmail", (blockers.get("loginDuplicateEmail") ?? 0) + matches);
  }
  const checkedEmployees = new Set();
  for (const employee of employees.keys()) {
    const path = new Set();
    for (let id = employee; id && !checkedEmployees.has(id); id = employees.get(id)?.manager) {
      if (path.has(id)) {
        increment(blockers, "managerCycle");
        break;
      }
      if (!employees.has(id)) {
        increment(blockers, "managerReference");
        break;
      }
      path.add(id);
    }
    for (const id of path) checkedEmployees.add(id);
  }
  const outsideEntries = Object.entries(outside);
  return {
    counts,
    excluded: Object.fromEntries(outsideEntries.filter(([key]) => excluded.has(key))),
    awaitingReconciliation: Object.fromEntries(outsideEntries.filter(([key, value]) => !excluded.has(key) && value > 0)),
    eligibleLoginRoles: Object.fromEntries(loginRoles),
    sourceLoginHolds: Object.fromEntries(holds),
    review: Object.fromEntries(review),
    blockers: Object.fromEntries(blockers),
  };
}

if (import.meta.main) {
  try {
    const result = await verify(process.stdin);
    console.log(JSON.stringify(result, null, 2));
    if (Object.keys(result.blockers).length || Object.keys(result.awaitingReconciliation).length) process.exitCode = 2;
  } catch {
    console.error("Export verification failed. Check the format, record order, and summary counts.");
    process.exitCode = 1;
  }
}
