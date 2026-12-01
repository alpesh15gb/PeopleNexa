import type { Prisma } from "@prisma/client";
import { hasTenantGrant, type WorkspaceContext } from "@/lib/access";

export function moduleEmployeeWhere(
  workspace: WorkspaceContext,
  resource: string,
  action = "read",
): Prisma.EmployeeWhereInput {
  const tenantId = workspace.tenant.id;
  if (hasTenantGrant(workspace, resource, action)) return { tenantId };

  const { employeeId, role } = workspace.membership;
  const scopes = role.grants.filter((grant) => grant.resource === resource && grant.action === action);
  const conditions: Prisma.EmployeeWhereInput[] = [];
  if (employeeId && scopes.some((grant) => grant.scope === "SELF")) conditions.push({ id: employeeId });
  if (employeeId && scopes.some((grant) => grant.scope === "DIRECT_REPORTS")) conditions.push({ managerId: employeeId });
  return conditions.length ? { tenantId, OR: conditions } : { tenantId, id: { in: [] } };
}
