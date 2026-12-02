import "server-only";

import type { Prisma } from "@prisma/client";
import { can, type WorkspaceContext } from "@/lib/access";
import { db } from "@/lib/db";
import { moduleEmployeeWhere } from "@/lib/module-access";

type ReviewSubject = { id: string; employeeId: string };
type GoalSnapshot = { title: string; kind: "GOAL" | "OKR"; dueDate: string; progress: number };

export async function captureFormalReviewGoals(
  tx: Prisma.TransactionClient,
  tenantId: string,
  cycle: { periodStart: Date | null; periodEnd: Date | null; dueDate: Date },
  reviews: ReviewSubject[],
) {
  if (!reviews.length) return;
  const goals = await tx.goal.findMany({
    where: {
      tenantId,
      employeeId: { in: reviews.map(({ employeeId }) => employeeId) },
      state: { in: ["APPROVED", "COMPLETE"] },
      dueDate: { gte: cycle.periodStart ?? undefined, lte: cycle.periodEnd ?? cycle.dueDate },
      OR: [{ outcome: null }, { outcome: { not: "CANCELLED" } }],
    },
    select: { employeeId: true, title: true, isObjective: true, dueDate: true, progress: true },
    orderBy: [{ dueDate: "asc" }, { id: "asc" }],
  });
  const byEmployee = new Map<string, GoalSnapshot[]>();
  for (const goal of goals) {
    const items = byEmployee.get(goal.employeeId) ?? [];
    items.push({ title: goal.title, kind: goal.isObjective ? "OKR" : "GOAL", dueDate: goal.dueDate.toISOString().slice(0, 10), progress: goal.progress });
    byEmployee.set(goal.employeeId, items);
  }
  const rows = reviews.map((review) => ({ reviewId: review.id, goalSnapshot: byEmployee.get(review.employeeId) ?? [] }));
  await tx.$executeRaw`
    INSERT INTO "FormalReviewState" ("tenantId", "reviewId", "goalSnapshot")
    SELECT ${tenantId}::uuid, capture."reviewId", capture."goalSnapshot"
    FROM jsonb_to_recordset(${JSON.stringify(rows)}::jsonb) AS capture("reviewId" uuid, "goalSnapshot" jsonb)
    ON CONFLICT ("tenantId", "reviewId") DO UPDATE SET "goalSnapshot" = EXCLUDED."goalSnapshot"
    WHERE "FormalReviewState"."goalSnapshot" IS NULL
  `;
}

function isGoalSnapshot(value: Prisma.JsonValue): value is GoalSnapshot {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    && typeof value.title === "string" && (value.kind === "GOAL" || value.kind === "OKR")
    && typeof value.dueDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value.dueDate)
    && typeof value.progress === "number" && value.progress >= 0 && value.progress <= 100;
}

export async function readFormalReviewGoals(workspace: WorkspaceContext, reviews: ReviewSubject[]) {
  const snapshots = new Map<string, GoalSnapshot[]>();
  if (!reviews.length || !can(workspace, "goals", "read")) return snapshots;
  const canReadGoals = await db.employee.findMany({
    where: { AND: [
      moduleEmployeeWhere(workspace, "goals"),
      { id: { in: [...new Set(reviews.map(({ employeeId }) => employeeId))] } },
    ] },
    select: { id: true },
  });
  const readableSubjects = new Set(canReadGoals.map(({ id }) => id));
  const allowedReviews = reviews.filter(({ employeeId }) => readableSubjects.has(employeeId)).map(({ id }) => id);
  if (!allowedReviews.length) return snapshots;
  const states = await db.formalReviewState.findMany({
    where: { tenantId: workspace.tenant.id, reviewId: { in: allowedReviews } },
    select: { reviewId: true, goalSnapshot: true },
  });
  for (const row of states) {
    if (Array.isArray(row.goalSnapshot)) snapshots.set(row.reviewId, row.goalSnapshot.filter(isGoalSnapshot));
  }
  return snapshots;
}
