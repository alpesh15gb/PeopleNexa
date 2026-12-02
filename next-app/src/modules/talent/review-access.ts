import type { Prisma, TalentReviewKind } from "@prisma/client";
import { workspaceAccessWhere, type ScopedGrant, type WorkspaceContext } from "@/lib/access";
import { moduleEmployeeWhere } from "@/lib/module-access";

export function reviewResource(kind: TalentReviewKind) {
  return kind === "PULSE" ? "pulse" : "performance";
}

export type ReviewResource = ReturnType<typeof reviewResource>;

export function canReviewSelf(grants: readonly ScopedGrant[], resource: ReviewResource) {
  return grants.some((grant) => grant.resource === resource && grant.action === "read" && (grant.scope === "SELF" || grant.scope === "ALL"));
}

export function canReviewDirectReport(grants: readonly ScopedGrant[], resource: ReviewResource) {
  const coversReport = (action: "read" | "approve") => grants.some(
    (grant) => grant.resource === resource && grant.action === action && (grant.scope === "DIRECT_REPORTS" || grant.scope === "ALL"),
  );
  return coversReport("read") && coversReport("approve");
}

export function reviewManagerScope(workspace: WorkspaceContext, resource: ReviewResource) {
  return { AND: [moduleEmployeeWhere(workspace, resource), moduleEmployeeWhere(workspace, resource, "approve")] };
}

export async function reviewerGrants(tx: Pick<Prisma.TransactionClient, "membership">, tenantId: string, resource: ReviewResource, employeeIds: string[]) {
  const accounts = await tx.membership.findMany({
    where: { tenantId, ...workspaceAccessWhere, user: { legacyLoginDisabled: false }, employeeId: { in: employeeIds } },
    select: { employeeId: true, role: { select: { grants: { where: { resource }, select: { resource: true, action: true, scope: true } } } } },
  });
  return new Map(accounts.map((account) => [account.employeeId, account.role.grants]));
}
