import "server-only";

import { Prisma, type OrganizationEntryKind } from "@prisma/client";
import type { WorkspaceContext } from "@/lib/access";
import { hasCurrentManageGrant, isPrismaError, serializable } from "./security";
import type { IdentityFormState } from "./validation";

export const entryKinds = {
  DEPARTMENT: { label: "Departments", singular: "Department", employeeField: "department" },
  LOCATION: { label: "Locations", singular: "Location", employeeField: "location" },
  JOB_TITLE: { label: "Job titles", singular: "Job title", employeeField: "jobTitle" },
} as const;

export function organizationKind(value: string): OrganizationEntryKind | undefined {
  return Object.hasOwn(entryKinds, value) ? value as OrganizationEntryKind : undefined;
}

export function validTimeZone(timeZone: string) {
  if (!timeZone || !/^[A-Za-z][A-Za-z0-9_+./-]*$/.test(timeZone)) return false;
  try {
    new Intl.DateTimeFormat("en", { timeZone }).format(new Date());
    return true;
  } catch {
    return false;
  }
}

export function entryKey(name: string) {
  return name.normalize("NFKC").trim().toLocaleLowerCase("en");
}

type SettingsInput = {
  name: string;
  legalName: string | null;
  timeZone: string;
  contactEmail: string | null;
  version: number;
};

async function recordChange(tx: Prisma.TransactionClient, context: WorkspaceContext, action: string, entityId: string, summary: string) {
  await tx.auditEvent.create({
    data: {
      tenantId: context.tenant.id, actorId: context.user.id, action,
      entityType: "organization", entityId, summary,
    },
  });
}

export async function updateOrganization(context: WorkspaceContext, input: SettingsInput): Promise<IdentityFormState> {
  const tenantId = context.tenant.id;
  const { name, legalName, timeZone, contactEmail, version } = input;
  try {
    return await serializable(async (tx) => {
      if (!await hasCurrentManageGrant(tx, context, "organization")) return { error: "Organization settings permissions changed." };
      const data = { legalName, timeZone, contactEmail };
      if (version === 0) {
        await tx.organizationSettings.create({ data: { tenantId, ...data } });
      } else {
        const updated = await tx.organizationSettings.updateMany({
          where: { tenantId, version },
          data: { ...data, version: { increment: 1 } },
        });
        if (updated.count !== 1) return { error: "Settings changed. Refresh the page and try again." };
      }
      await tx.tenant.update({ where: { id: tenantId }, data: { name } });
      await recordChange(tx, context, "organization.settings-updated", tenantId, "Updated workspace information and organization settings.");
      return { message: "Organization settings saved." };
    });
  } catch (error) {
    if (isPrismaError(error, "P2002") || isPrismaError(error, "P2034")) {
      return { error: "Settings changed. Refresh the page and try again." };
    }
    throw error;
  }
}

export async function createOrganizationEntry(context: WorkspaceContext, kind: OrganizationEntryKind, name: string): Promise<IdentityFormState> {
  try {
    return await serializable(async (tx) => {
      if (!await hasCurrentManageGrant(tx, context, "organization")) return { error: "Organization settings permissions changed." };
      const entry = await tx.organizationEntry.create({
        data: { tenantId: context.tenant.id, kind, name, normalizedName: entryKey(name) },
        select: { id: true },
      });
      await recordChange(tx, context, "organization.entry-added", entry.id, `Added ${entryKinds[kind].singular.toLowerCase()} ${name}.`);
      return { message: `${entryKinds[kind].singular} added.` };
    });
  } catch (error) {
    if (isPrismaError(error, "P2002")) return { error: "This name is already in the reference list." };
    if (isPrismaError(error, "P2034")) return { error: "The reference list changed. Try again." };
    throw error;
  }
}

export async function updateOrganizationEntry(
  context: WorkspaceContext,
  id: string,
  version: number,
  operation: "rename" | "archive" | "restore",
  name: string,
): Promise<IdentityFormState> {
  const tenantId = context.tenant.id;
  try {
    return await serializable(async (tx) => {
      if (!await hasCurrentManageGrant(tx, context, "organization")) return { error: "Organization settings permissions changed." };
      const entry = await tx.organizationEntry.findFirst({ where: { tenantId, id, version } });
      if (!entry) return { error: "This entry changed. Refresh the page and try again." };
      const label = entryKinds[entry.kind].singular;
      const field = entryKinds[entry.kind].employeeField;
      const employeeWhere: Prisma.EmployeeWhereInput = {
        tenantId,
        [field]: { equals: entry.name, mode: "insensitive" },
      };
      if (entry.archivedAt && operation !== "restore") return { error: "Restore this entry before editing it." };
      if (operation === "restore" && !entry.archivedAt) return { error: "This entry is already active." };
      if (operation === "rename" && entry.name === name) return { message: "The entry already has that name." };
      if (operation === "archive" && await tx.employee.count({ where: employeeWhere })) {
        return { error: "Reassign employee records that use this entry before archiving it." };
      }

      const data = operation === "rename"
        ? { name, normalizedName: entryKey(name) }
        : { archivedAt: operation === "archive" ? new Date() : null };
      const update = await tx.organizationEntry.updateMany({
        where: { tenantId, id, version },
        data: { ...data, version: { increment: 1 } },
      });
      if (update.count !== 1) return { error: "This entry changed. Refresh the page and try again." };
      if (operation === "rename") {
        await tx.employee.updateMany({ where: employeeWhere, data: { [field]: name, version: { increment: 1 } } });
      }

      const past = operation === "rename" ? "renamed" : operation === "archive" ? "archived" : "restored";
      await recordChange(tx, context, `organization.entry-${past}`, id, `The ${label.toLowerCase()} ${entry.name} was ${past}.`);
      return { message: `${label} ${past}.` };
    });
  } catch (error) {
    if (isPrismaError(error, "P2002")) return { error: "This name is already in the reference list." };
    if (isPrismaError(error, "P2034")) return { error: "The reference list changed. Try again." };
    throw error;
  }
}
