import "server-only";

import { createHash } from "node:crypto";
import type { GrantScope, Prisma } from "@prisma/client";
import { scopeCovers } from "@/lib/access";

export { scopeCovers } from "@/lib/access";

export type RoleCapability = { resource: string; action: string; scope: GrantScope };

const builtInKeys = ["ADMIN", "HR", "MANAGER", "EMPLOYEE", "RECRUITER", "CASE_REVIEWER"];
const capabilityLabels: Record<string, string> = {
  "employee/read": "View employee records",
  "employee/write": "Add and edit employees",
  "employee/private": "View private contact details",
  "role/manage": "Manage workspace roles",
  "audit/read": "View the audit log",
  "payroll/manage": "Manage payroll and download payroll files",
};

export const scopeLabels: Record<GrantScope, string> = {
  ALL: "Workspace",
  DIRECT_REPORTS: "Direct reports",
  SELF: "Own record",
  LOCATION: "Assigned location",
};

export function capabilityName(capability: RoleCapability) {
  return capabilityLabels[`${capability.resource}/${capability.action}`]
    ?? capability.action.charAt(0).toUpperCase() + capability.action.slice(1);
}

export function capabilityKey({ resource, action, scope }: RoleCapability) {
  return `${resource}/${action}/${scope}`;
}

export function isCustomRole(key: string) {
  return key.startsWith("CUSTOM_");
}

export function roleFingerprint(role: { name: string; description: string; grants: RoleCapability[] }) {
  return createHash("sha256")
    .update(JSON.stringify([role.name, role.description, role.grants.map(capabilityKey).sort()]))
    .digest("hex");
}

export async function delegableCapabilities(
  client: Pick<Prisma.TransactionClient, "roleGrant">,
  tenantId: string,
  actorGrants: readonly RoleCapability[],
) {
  const builtIn = await client.roleGrant.findMany({
    where: { tenantId, role: { key: { in: builtInKeys } }, NOT: { resource: "role", action: "manage" } },
    select: { resource: true, action: true, scope: true },
    distinct: ["resource", "action", "scope"],
    orderBy: [{ resource: "asc" }, { action: "asc" }, { scope: "asc" }],
  });
  return builtIn.filter((grant) => scopeCovers(actorGrants, grant));
}
