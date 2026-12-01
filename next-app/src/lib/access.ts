import type { GrantScope, Prisma } from "@prisma/client";

export const workspaceAccessWhere = {
  OR: [{ employeeId: null }, { employee: { is: { status: { not: "INACTIVE" } } } }],
} satisfies Prisma.MembershipWhereInput;

export type WorkspaceContext = {
  user: { id: string; name: string; email: string };
  tenant: { id: string; slug: string; name: string };
  membership: {
    id: string;
    employeeId: string | null;
    role: {
      id: string;
      key: string;
      name: string;
      grants: { resource: string; action: string; scope: GrantScope }[];
    };
  };
};

export type ScopedGrant = WorkspaceContext["membership"]["role"]["grants"][number];

export function scopeCovers(actorGrants: readonly ScopedGrant[], candidate: ScopedGrant) {
  return actorGrants.some((holder) => holder.resource === candidate.resource && holder.action === candidate.action
    && (holder.scope === "ALL" || holder.scope === candidate.scope));
}

export function can(context: WorkspaceContext, resource: string, action: string) {
  return context.membership.role.grants.some(
    (grant) => grant.resource === resource && grant.action === action,
  );
}

export function hasTenantGrant(context: WorkspaceContext, resource: string, action: string) {
  return context.membership.role.grants.some(
    (grant) => grant.resource === resource && grant.action === action && grant.scope === "ALL",
  );
}

export function employeeWhere(
  context: WorkspaceContext,
  action: "read" | "write" | "private" = "read",
): Prisma.EmployeeWhereInput {
  const tenant = { tenantId: context.tenant.id };
  if (hasTenantGrant(context, "employee", action)) return tenant;

  const { employeeId, role } = context.membership;
  if (!employeeId) return { ...tenant, id: { in: [] } };

  const scopes = role.grants
    .filter((grant) => grant.resource === "employee" && grant.action === action)
    .map((grant) => grant.scope);
  const conditions: Prisma.EmployeeWhereInput[] = [];
  if (scopes.includes("SELF")) conditions.push({ id: employeeId });
  if (scopes.includes("DIRECT_REPORTS")) conditions.push({ managerId: employeeId });

  return conditions.length
    ? { ...tenant, OR: conditions }
    : { ...tenant, id: { in: [] } };
}
