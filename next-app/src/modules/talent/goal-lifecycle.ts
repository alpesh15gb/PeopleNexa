import type { TalentGoalOutcome, TalentGoalState } from "@prisma/client";
import { ensure, type TalentTransaction } from "./server";

export const goalStates = ["DRAFT", "PENDING", "APPROVED", "REJECTED", "COMPLETE"] as const satisfies readonly TalentGoalState[];
export const goalOutcomes = ["ACHIEVED", "PARTIALLY_ACHIEVED", "NOT_ACHIEVED", "CANCELLED"] as const satisfies readonly TalentGoalOutcome[];

export const goalStateNames: Record<TalentGoalState, string> = {
  DRAFT: "Draft", PENDING: "Pending review", APPROVED: "Active", REJECTED: "Returned", COMPLETE: "Closed",
};

export const goalOutcomeNames: Record<TalentGoalOutcome, string> = {
  ACHIEVED: "Achieved", PARTIALLY_ACHIEVED: "Partially achieved", NOT_ACHIEVED: "Not achieved", CANCELLED: "Cancelled",
};

export function isEditableGoal(state: TalentGoalState) {
  return state === "DRAFT" || state === "REJECTED";
}

export async function checkGoalPeriod(tx: TalentTransaction, tenantId: string, periodId: string | null, dueDate: Date) {
  if (!periodId) return;
  const period = await tx.talentGoalPeriod.findFirst({ where: { tenantId, id: periodId }, select: { startsOn: true, endsOn: true } });
  ensure(period && dueDate >= period.startsOn && dueDate <= period.endsOn, "Choose a workspace period that contains the due date.");
}

export async function checkGoalParent(tx: TalentTransaction, tenantId: string, employeeId: string, parentId: string | null, goalId?: string) {
  if (!parentId) return;
  const parent = await tx.goal.findFirst({
    where: { tenantId, id: parentId },
    select: { id: true, employeeId: true, parentId: true, alignable: true, state: true },
  });
  ensure(parent && parent.id !== goalId, "Choose an available alignment goal.");
  if (parent.employeeId !== employeeId) {
    const employee = await tx.employee.findFirst({ where: { tenantId, id: employeeId }, select: { managerId: true } });
    ensure(parent.alignable && parent.state === "APPROVED" && employee?.managerId === parent.employeeId,
      "Alignment is available for your own goals and goals your direct manager has shared.");
  }
  const [result] = await tx.$queryRaw<{ blocked: boolean }[]>`
    WITH RECURSIVE ancestry("id", "parentId") AS (
      SELECT "id", "parentId" FROM "Goal" WHERE "tenantId" = ${tenantId}::uuid AND "id" = ${parentId}::uuid
      UNION ALL
      SELECT g."id", g."parentId" FROM "Goal" g
      JOIN ancestry a ON g."id" = a."parentId"
      WHERE g."tenantId" = ${tenantId}::uuid
    ) CYCLE "id" SET loop USING ancestry_path
    SELECT EXISTS(SELECT 1 FROM ancestry WHERE loop OR "id" = ${goalId ?? null}::uuid) AS blocked
  `;
  ensure(result && !result.blocked, "This alignment would create a goal cycle.");
}
