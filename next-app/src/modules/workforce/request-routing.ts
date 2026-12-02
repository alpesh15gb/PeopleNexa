import type { ServiceRequestState } from "@prisma/client";
import { hasTenantGrant, type WorkspaceContext } from "@/lib/access";
import { canReview, canSubmit, type StaffMember } from "./common";

type Route = { approvalStages: number | null; requiresApproval: boolean };
type RoutedRequest = Route & {
  state: ServiceRequestState;
  employeeId: string;
  assignedToId: string | null;
  approvedStages: number;
  firstApproverId: string | null;
};

export function approvalStages(item: Route) {
  return item.approvalStages ?? (item.requiresApproval ? 1 : 0);
}

export function approvalLabel(stages: number) {
  if (stages === 2) return "Needs approval from your manager, then HR";
  if (stages === 1) return "Needs one approval";
  return "No approval needed, goes straight to the team that handles it";
}

export function hasSupervisorGrant(context: WorkspaceContext) {
  return hasTenantApproval(context) || context.membership.role.grants.some((grant) =>
    grant.resource === "requests" && grant.action === "approve" && grant.scope === "DIRECT_REPORTS");
}

export function hasTenantApproval(context: WorkspaceContext) {
  return hasTenantGrant(context, "requests", "manage") || hasTenantGrant(context, "requests", "approve");
}

export function requestPermissions(context: WorkspaceContext, employee: StaffMember | undefined, item: RoutedRequest) {
  const stages = approvalStages(item);
  const employeeId = context.membership.employeeId;
  const own = item.employeeId === employeeId && canSubmit(context, "requests");
  const assigned = stages === 2 && !!employeeId && employeeId !== item.employeeId
    && item.assignedToId === employeeId && hasSupervisorGrant(context);
  const review = canReview(context, "requests", employee) || assigned;
  const pending = item.state === "PENDING";
  const approve = pending && (stages === 1 ? review : stages === 2 && (
    item.approvedStages === 0
      ? assigned
      : item.approvedStages === 1 && !!item.firstApproverId && item.employeeId !== employeeId
        && hasTenantApproval(context) && item.firstApproverId !== context.user.id
  ));

  return {
    stages,
    approve,
    reject: pending && (stages ? approve : review),
    complete: review && (item.state === "APPROVED" || (pending && stages === 0)),
    withdraw: own && pending,
    note: (own || review) && (pending || item.state === "APPROVED"),
  };
}
