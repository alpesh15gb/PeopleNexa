"use server";

import { EmployeeStatus, EmploymentType, Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { employeeWhere, hasTenantGrant, legacyLocationManagerRoleKey, workspaceAccessWhere } from "@/lib/access";
import { requireWorkspace } from "@/lib/auth";
import { db } from "@/lib/db";
import { employeeStatuses, employmentTypes, isRecordId, type EmployeeFormState } from "@/modules/people/employee";
import { canEditReporting, currentPeopleContext, reportingManagerError } from "@/modules/people/reporting";
import { employeeHref, profileTab, readDirectoryContext } from "./directory-context";

type MutationResult = { id: string } | { state: EmployeeFormState };

function field(form: FormData, key: string) {
  const value = form.get(key);
  return typeof value === "string" ? value.trim() : "";
}

function validateEmployee(form: FormData, existing: {
  employeeNumber: string;
  workEmail: string | null;
  employmentType: EmploymentType | null;
  startDate: Date | null;
} | null) {
  const fieldErrors: NonNullable<EmployeeFormState["fieldErrors"]> = {};
  const requiredText = (
    key: "firstName" | "lastName" | "department" | "jobTitle" | "location",
    max: number,
  ) => {
    const value = field(form, key);
    if (!value || value.length > max) fieldErrors[key] = `Enter a value of up to ${max} characters.`;
    return value;
  };

  const submittedEmployeeNumber = form.get("employeeNumber");
  const retainsEmployeeNumber = existing !== null && submittedEmployeeNumber === existing.employeeNumber;
  const employeeNumber = retainsEmployeeNumber ? existing.employeeNumber : field(form, "employeeNumber").toUpperCase();
  if (!retainsEmployeeNumber && !/^[A-Z0-9][A-Z0-9_-]{0,29}$/.test(employeeNumber)) {
    fieldErrors.employeeNumber = "Use 1–30 letters, numbers, hyphens or underscores.";
  }

  const firstName = requiredText("firstName", 80);
  const lastName = requiredText("lastName", 80);
  const department = requiredText("department", 100);
  const jobTitle = requiredText("jobTitle", 100);
  const location = requiredText("location", 100);
  const workEmail = field(form, "workEmail").toLowerCase() || null;
  if (workEmail ? !validEmail(workEmail) : existing?.workEmail !== null) fieldErrors.workEmail = "Enter a valid work email address.";

  const employmentType = (field(form, "employmentType") || null) as EmploymentType | null;
  if (employmentType ? !employmentTypes.includes(employmentType) : existing?.employmentType !== null) {
    fieldErrors.employmentType = "Select an employment type.";
  }

  const status = field(form, "status") as EmployeeStatus;
  if (!employeeStatuses.includes(status)) fieldErrors.status = "Select an employee status.";

  const rawDate = field(form, "startDate");
  const startDate = rawDate ? new Date(`${rawDate}T00:00:00.000Z`) : null;
  if (startDate
    ? !/^\d{4}-\d{2}-\d{2}$/.test(rawDate) || !Number.isFinite(startDate.valueOf()) || startDate.toISOString().slice(0, 10) !== rawDate
    : existing?.startDate !== null) {
    fieldErrors.startDate = "Enter a valid start date.";
  }

  return {
    fieldErrors,
    data: { employeeNumber, firstName, lastName, workEmail, department, jobTitle, location, employmentType, status, startDate },
  };
}

function validEmail(value: string) {
  return value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

function issue(errors: NonNullable<EmployeeFormState["fieldErrors"]>) {
  return { state: { error: "Review the highlighted fields.", fieldErrors: errors } };
}

export async function saveEmployee(
  workspaceSlug: string,
  employeeId: string | null,
  returnContext: { directory: string; tab?: ReturnType<typeof profileTab> },
  _previous: EmployeeFormState,
  form: FormData,
): Promise<EmployeeFormState> {
  const session = await requireWorkspace(workspaceSlug);
  if (employeeId && !isRecordId(employeeId)) return { error: "Employee record unavailable." };

  const version = Number(field(form, "version"));
  const requestedManagerId = form.has("managerId") ? field(form, "managerId") || null : undefined;

  const save = () => db.$transaction<MutationResult>(async (tx) => {
    const context = await currentPeopleContext(tx, session);
    if (!context) return { state: { error: "Your workspace access has changed." } };
    const canCreate = hasTenantGrant(context, "employee", "write");
    const scope = {
      AND: [employeeWhere(context, "read"), employeeWhere(context, "write")],
    } satisfies Prisma.EmployeeWhereInput;

    if (!employeeId && !canCreate) return { state: { error: "You do not have permission to add employees." } };
    const existing = employeeId
      ? await tx.employee.findFirst({
          where: { id: employeeId, ...scope },
          select: {
            version: true,
            employeeNumber: true,
            workEmail: true,
            employmentType: true,
            startDate: true,
            managerId: true,
            location: true,
            status: true,
            membership: { select: { id: true, userId: true, role: { select: { key: true } } } },
          },
        })
      : null;

    if (employeeId && !existing) return { state: { error: "Employee record unavailable." } };
    if (existing && (version !== existing.version || !Number.isInteger(version))) {
      return { state: { error: "This record changed. Reload the page before saving." } };
    }
    const { data, fieldErrors } = validateEmployee(form, existing);
    if (Object.keys(fieldErrors).length) return issue(fieldErrors);

    const wasInactive = existing?.status === EmployeeStatus.INACTIVE;
    const isInactive = data.status === EmployeeStatus.INACTIVE;
    const changesWorkspaceAccess = Boolean(existing?.membership && wasInactive !== isInactive);
    if (changesWorkspaceAccess && !hasTenantGrant(context, "role", "manage")) {
      return issue({ status: "A workspace administrator must change the status of an employee whose access would change." });
    }
    const locationChanged = existing && existing.location !== data.location;
    if (locationChanged && existing.membership?.role.key === legacyLocationManagerRoleKey) {
      return issue({ location: "This manager’s location comes from their imported location assignment." });
    }
    const suspendingMember = !wasInactive && isInactive ? existing?.membership : null;
    if (suspendingMember?.role.key === "ADMIN") {
      const anotherAdmin = await tx.membership.findFirst({
        where: { id: { not: suspendingMember.id }, tenantId: context.tenant.id, role: { key: "ADMIN" }, ...workspaceAccessWhere },
        select: { id: true },
      });
      if (!anotherAdmin) return issue({ status: "Keep at least one active workspace administrator." });
    }

    const mayEditPrivate = employeeId
      ? Boolean(await tx.employee.findFirst({
          where: { AND: [employeeWhere(context, "private"), { id: employeeId }] },
          select: { id: true },
        }))
      : hasTenantGrant(context, "employee", "private");
    const phone = field(form, "phone");
    const personalEmail = field(form, "personalEmail").toLowerCase();
    if (mayEditPrivate && form.has("phone") && phone.length > 40) {
      return issue({ phone: "Enter a phone number of up to 40 characters." });
    }
    if (mayEditPrivate && form.has("personalEmail") && personalEmail && !validEmail(personalEmail)) {
      return issue({ personalEmail: "Enter a valid personal email address." });
    }
    const privateData = mayEditPrivate
      ? {
          ...(form.has("phone") ? { phone: phone || null } : {}),
          ...(form.has("personalEmail") ? { personalEmail: personalEmail || null } : {}),
        }
      : {};

    const changeManager = canEditReporting(context) &&
      requestedManagerId !== undefined && requestedManagerId !== existing?.managerId;
    if (changeManager && requestedManagerId) {
      const error = await reportingManagerError(tx, context, employeeId, requestedManagerId);
      if (error) return issue({ managerId: error });
    }
    const managerData = changeManager ? { managerId: requestedManagerId, reportingGroup: null } : {};

    let id: string;
    if (employeeId) {
      const update = await tx.employee.updateMany({
        where: { id: employeeId, version, ...scope },
        data: { ...data, ...privateData, ...managerData, version: { increment: 1 } },
      });
      if (!update.count) return { state: { error: "This record changed. Reload the page before saving." } };
      id = employeeId;
      if (locationChanged) {
        await tx.legacyEmployeeAssignment.updateMany({
          where: { tenantId: context.tenant.id, employeeId, scopeRevokedAt: null },
          data: { scopeRevokedAt: new Date() },
        });
      }
      if (!wasInactive && isInactive) {
        const now = new Date();
        await tx.employeeInvitation.updateMany({
          where: { tenantId: context.tenant.id, employeeId, acceptedAt: null, revokedAt: null, expiresAt: { gt: now } },
          data: { revokedAt: now },
        });
      }
      if (suspendingMember) {
        const anotherWorkspace = await tx.membership.findFirst({
          where: { userId: suspendingMember.userId, tenantId: { not: context.tenant.id }, ...workspaceAccessWhere },
          select: { id: true },
        });
        if (!anotherWorkspace) await tx.session.deleteMany({ where: { userId: suspendingMember.userId } });
      }
    } else {
      const employee = await tx.employee.create({
        data: { ...data, ...privateData, ...managerData, tenantId: context.tenant.id },
        select: { id: true },
      });
      id = employee.id;
    }

    await tx.auditEvent.create({
      data: {
        tenantId: context.tenant.id,
        actorId: context.user.id,
        entityType: "Employee",
        entityId: id,
        action: changesWorkspaceAccess
          ? isInactive ? "employee.access-suspended" : "employee.access-restored"
          : employeeId ? "employee.updated" : "employee.created",
        summary: changesWorkspaceAccess
          ? `${isInactive ? "Suspended" : "Restored"} workspace access for ${data.firstName} ${data.lastName}`
          : `${employeeId ? "Updated" : "Added"} employee ${data.firstName} ${data.lastName}`,
      },
    });
    return { id };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });

  let result: MutationResult | undefined;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      result = await save();
      break;
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError) {
        if (error.code === "P2034") continue;
        if (error.code === "P2002") {
          return { error: "This workspace already has an employee with that ID or work email." };
        }
      }
      throw error;
    }
  }

  if (!result) return { error: "Another update is in progress. Try again." };
  if ("state" in result) return result.state;

  const workspacePath = `/w/${session.tenant.slug}`;
  const profilePath = `${workspacePath}/people/${result.id}`;
  revalidatePath(`${workspacePath}/home`);
  revalidatePath(`${workspacePath}/people`);
  revalidatePath(`${workspacePath}/people/hierarchy`);
  revalidatePath(profilePath);
  redirect(employeeHref(profilePath, readDirectoryContext(returnContext.directory), profileTab(returnContext.tab)));
}
