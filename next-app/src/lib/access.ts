import type { GrantScope, Prisma } from "@prisma/client";
import { legacyLocationManagerRoleKey } from "../../prisma/workspace-grants";

export { legacyLocationManagerRoleKey };

export const workspaceAccessWhere = {
  OR: [{ employeeId: null }, { employee: { is: { status: { not: "INACTIVE" } } } }],
} satisfies Prisma.MembershipWhereInput;

export const workspaceMembershipSelect = {
  id: true,
  employeeId: true,
  employee: {
    select: {
      status: true,
      legacyAssignment: { select: { assignedLocationSourceId: true, loginOnly: true, scopeRevokedAt: true } },
    },
  },
  role: {
    select: {
      id: true,
      key: true,
      name: true,
      grants: { select: { resource: true, action: true, scope: true } },
    },
  },
} satisfies Prisma.MembershipSelect;

export type WorkspaceContext = {
  user: { id: string; name: string; email: string };
  tenant: { id: string; slug: string; name: string };
  membership: Prisma.MembershipGetPayload<{ select: typeof workspaceMembershipSelect }>;
};

export type ScopedGrant = { resource: string; action: string; scope: GrantScope };

export function scopeCovers(actorGrants: readonly ScopedGrant[], candidate: ScopedGrant) {
  return actorGrants.some((holder) => holder.resource === candidate.resource && holder.action === candidate.action
    && (holder.scope === "ALL" || holder.scope === candidate.scope));
}

export function can(context: WorkspaceContext, resource: string, action: string) {
  const location = assignedLocationScope(context, resource, action);
  return context.membership.role.grants.some(
    (grant) => grant.resource === resource && grant.action === action && (grant.scope !== "LOCATION" || Boolean(location)),
  );
}

export function assignedLocationScope(context: WorkspaceContext, resource: string, action: string) {
  const { employee, role } = context.membership;
  if (role.key !== legacyLocationManagerRoleKey || employee?.status !== "ACTIVE" || employee.legacyAssignment?.scopeRevokedAt) return null;
  if (!role.grants.some((grant) => grant.scope === "LOCATION" && grant.resource === resource && grant.action === action)) return null;
  return employee.legacyAssignment?.assignedLocationSourceId || null;
}

export function hasTenantGrant(context: WorkspaceContext, resource: string, action: string) {
  return context.membership.role.grants.some(
    (grant) => grant.resource === resource && grant.action === action && grant.scope === "ALL",
  );
}

export function ownProfileEmployeeId(context: WorkspaceContext) {
  const { employeeId, role } = context.membership;
  return employeeId && role.grants.some((grant) =>
    grant.resource === "employee" && grant.action === "read" && (grant.scope === "SELF" || grant.scope === "ALL"),
  ) ? employeeId : null;
}

export function employeeWhere(
  context: WorkspaceContext,
  action: "read" | "write" | "private" = "read",
): Prisma.EmployeeWhereInput {
  return scopedEmployeeWhere(context, "employee", action);
}

export function scopedEmployeeWhere(context: WorkspaceContext, resource: string, action: string): Prisma.EmployeeWhereInput {
  const tenant = { tenantId: context.tenant.id };
  if (hasTenantGrant(context, resource, action)) return tenant;

  const { employeeId, role } = context.membership;
  if (!employeeId) return { ...tenant, id: { in: [] } };

  const scopes = role.grants
    .filter((grant) => grant.resource === resource && grant.action === action)
    .map((grant) => grant.scope);
  const conditions: Prisma.EmployeeWhereInput[] = [];
  if (scopes.includes("SELF")) conditions.push({ id: employeeId });
  if (scopes.includes("DIRECT_REPORTS")) conditions.push({ managerId: employeeId });
  const location = assignedLocationScope(context, resource, action);
  if (location) {
    conditions.push({
      legacyAssignment: {
        is: {
          effectiveLocationSourceId: location,
          loginOnly: false,
          scopeRevokedAt: null,
          ...(resource === "attendance" ? { branchSourceId: { not: null } } : {}),
        },
      },
      ...(resource === "attendance" ? { status: "ACTIVE" } : {}),
    });
  }

  return conditions.length
    ? { ...tenant, OR: conditions }
    : { ...tenant, id: { in: [] } };
}
