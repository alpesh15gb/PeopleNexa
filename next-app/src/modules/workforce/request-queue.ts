import "server-only";
import type { Prisma } from "@prisma/client";
import { hasTenantGrant, type WorkspaceContext } from "@/lib/access";
import { canManage, canReview, type StaffMember } from "./common";
import { hasSupervisorGrant, hasTenantApproval } from "./request-routing";

export function requestQueueScope(context: WorkspaceContext, staff: StaffMember[], actionable = false): Prisma.ServiceRequestWhereInput {
  const tenantId = context.tenant.id;
  const employeeId = context.membership.employeeId;
  const assigned: Prisma.ServiceRequestWhereInput | undefined = employeeId && hasSupervisorGrant(context)
    ? { assignedToId: employeeId, approvalStages: 2, employeeId: { not: employeeId } }
    : undefined;
  const scope: Prisma.ServiceRequestWhereInput = canManage(context, "requests") || hasTenantGrant(context, "requests", "read")
    ? { tenantId }
    : { tenantId, OR: [{ employeeId: { in: staff.map((person) => person.id) } }, ...(assigned ? [assigned] : [])] };
  if (!actionable) return scope;

  const reviewable = { employeeId: { in: staff.filter((person) => canReview(context, "requests", person)).map((person) => person.id) } };
  const conditions: Prisma.ServiceRequestWhereInput[] = [
    { ...reviewable, state: "APPROVED" },
    { ...reviewable, state: "PENDING", OR: [{ approvalStages: { in: [0, 1] } }, { approvalStages: null }] },
  ];
  if (assigned) {
    conditions.push({ ...assigned, state: "APPROVED" }, { ...assigned, state: "PENDING", approvedStages: 0 });
  }
  if (hasTenantApproval(context)) {
    conditions.push({
      state: "PENDING", approvalStages: 2, approvedStages: 1,
      ...(employeeId ? { employeeId: { not: employeeId } } : {}),
      AND: [{ firstApproverId: { not: null } }, { firstApproverId: { not: context.user.id } }],
    });
  }
  return { AND: [scope, { OR: conditions }] };
}
