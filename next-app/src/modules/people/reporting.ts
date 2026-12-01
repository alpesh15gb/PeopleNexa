import "server-only";

import { EmployeeStatus, type Prisma } from "@prisma/client";
import { employeeWhere, hasTenantGrant, workspaceAccessWhere, type WorkspaceContext } from "@/lib/access";
import { isRecordId } from "./employee";

export function canEditReporting(context: WorkspaceContext) {
  return hasTenantGrant(context, "employee", "read") && hasTenantGrant(context, "employee", "write");
}

export async function currentPeopleContext(tx: Prisma.TransactionClient, context: WorkspaceContext) {
  const membership = await tx.membership.findFirst({
    where: {
      id: context.membership.id,
      tenantId: context.tenant.id,
      userId: context.user.id,
      ...workspaceAccessWhere,
    },
    select: {
      id: true,
      employeeId: true,
      role: { select: { id: true, key: true, name: true, grants: true } },
    },
  });
  return membership ? { ...context, membership } : null;
}

export async function reportingManagerError(
  tx: Prisma.TransactionClient,
  context: WorkspaceContext,
  employeeId: string | null,
  managerId: string,
) {
  if (!isRecordId(managerId)) return "Select an available manager.";
  const target = await tx.employee.findFirst({
    where: { AND: [employeeWhere(context), { id: managerId, status: { not: EmployeeStatus.INACTIVE } }] },
    select: { id: true, managerId: true },
  });
  if (!target) return "Select an active manager in this workspace.";

  const seen = new Set(employeeId ? [employeeId] : []);
  let current: typeof target | null = target;
  while (current) {
    if (seen.has(current.id)) return "Choose a manager outside this employee’s reporting chain.";
    seen.add(current.id);
    current = current.managerId
      ? await tx.employee.findFirst({
          where: { tenantId: context.tenant.id, id: current.managerId },
          select: { id: true, managerId: true },
        })
      : null;
  }
  return null;
}
