import "server-only";

import type { Prisma, TalentReviewEvaluator } from "@prisma/client";
import { can, hasTenantGrant, type WorkspaceContext } from "@/lib/access";
import { db } from "@/lib/db";
import { moduleEmployeeWhere } from "@/lib/module-access";
import { canReviewSelf, reviewManagerScope } from "./review-access";

export type FormalReviewView = "my" | "team" | "manage" | "setup";
export type FormalReviewStatus = "action" | "all" | "open" | "published" | "cancelled";

export function reviewView(value: unknown): FormalReviewView | undefined {
  if (value === "my" || value === "team" || value === "manage" || value === "setup") return value;
}

export function reviewStatus(value: unknown): FormalReviewStatus {
  return value === "all" || value === "open" || value === "published" || value === "cancelled" ? value : "action";
}

export function formalReviewReturn(form: FormData, fallback: FormalReviewView) {
  const view = reviewView(form.get("review view")) ?? fallback;
  const query = new URLSearchParams({ view, status: reviewStatus(form.get("review status")) });
  const page = form.get("review page");
  if (typeof page === "string" && /^[1-9]\d{0,8}$/.test(page)) query.set("page", page);
  const cycle = form.get("review cycle");
  if (typeof cycle === "string" && /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(cycle)) query.set("cycle", cycle);
  const staff = form.get("review staff");
  if (typeof staff === "string" && staff.trim() && staff.length <= 80) query.set("q", staff.trim());
  return query;
}

export const activeFormalReview = {
  OR: [{ formalState: null }, { formalState: { is: { cancelledAt: null } } }],
} satisfies Prisma.TalentReviewWhereInput;

export async function formalReviewScope(workspace: WorkspaceContext) {
  const { tenant: { id: tenantId }, membership: { employeeId, role } } = workspace;
  const canSelf = Boolean(employeeId && canReviewSelf(role.grants, "performance"));
  const canManage = hasTenantGrant(workspace, "performance", "manage");
  const canSeeTeam = Boolean(employeeId && role.grants.some(
    (grant) => grant.resource === "performance" && grant.action === "read" && grant.scope !== "SELF",
  ));
  const assignments = canSeeTeam ? await db.talentReview.findMany({
    where: { tenantId, managerId: employeeId, cycle: { kind: "PERFORMANCE" } },
    distinct: ["employeeId"],
    select: { employeeId: true },
  }) : [];
  const subjects = assignments.map(({ employeeId: id }) => id);
  const [readable, approvable] = subjects.length ? await Promise.all([
    db.employee.findMany({
      where: { AND: [{ id: { in: subjects } }, moduleEmployeeWhere(workspace, "performance")] },
      select: { id: true },
    }),
    can(workspace, "performance", "approve") ? db.employee.findMany({
      where: { id: { in: subjects }, ...reviewManagerScope(workspace, "performance") },
      select: { id: true },
    }) : [],
  ]) : [[], []];
  return {
    tenantId, employeeId, canSelf, canManage, canSeeTeam,
    readable: readable.map(({ id }) => id),
    approvable: approvable.map(({ id }) => id),
  };
}

export type FormalReviewScope = Awaited<ReturnType<typeof formalReviewScope>>;

function pendingResponse(evaluator: TalentReviewEvaluator): Prisma.TalentReviewWhereInput {
  return {
    completedAt: null,
    cycle: { state: "OPEN" },
    responses: { none: { evaluator, submittedAt: { not: null } } },
  };
}

export function formalReviewWhere(scope: FormalReviewScope, view: Exclude<FormalReviewView, "setup">, status: FormalReviewStatus): Prisma.TalentReviewWhereInput {
  const nonDraft = { cycle: { state: { not: "DRAFT" as const } } };
  const visibility = view === "manage" ? (scope.canManage ? {} : { id: { in: [] } }) : view === "my"
    ? { ...nonDraft, employeeId: scope.canSelf && scope.employeeId ? scope.employeeId : { in: [] } }
    : { ...nonDraft, managerId: scope.employeeId, employeeId: { in: scope.canSeeTeam ? scope.readable : [] } };
  let state: Prisma.TalentReviewWhereInput = {};
  if (status === "action") {
    if (view === "my") {
      state = { OR: [
        pendingResponse("EMPLOYEE"),
        { formalState: { is: { publishedAt: { not: null }, acknowledgedAt: null } } },
      ] };
    } else if (view === "team") {
      state = { ...pendingResponse("MANAGER"), employeeId: { in: scope.approvable } };
    } else {
      state = {
        completedAt: { not: null },
        OR: [{ formalState: null }, { formalState: { is: { publishedAt: null } } }],
      };
    }
  } else if (status === "published") {
    state = { formalState: { is: { publishedAt: { not: null } } } };
  } else if (status === "cancelled") {
    state = { formalState: { is: { cancelledAt: { not: null } } } };
  } else if (status === "open") {
    state = { completedAt: null, cycle: { state: "OPEN" } };
  }
  return {
    tenantId: scope.tenantId,
    cycle: { kind: "PERFORMANCE" },
    AND: [visibility, state, ...(status === "action" || status === "open" ? [activeFormalReview] : [])],
  };
}

export async function formalReviewInbox(workspace: WorkspaceContext) {
  if (!can(workspace, "performance", "read")) return [];
  const scope = await formalReviewScope(workspace);
  const queues = [
    { view: "my", label: "Performance reviews for you", show: scope.canSelf },
    { view: "team", label: "Team evaluations to write", show: scope.canSeeTeam },
    { view: "manage", label: "Performance reviews to publish", show: scope.canManage },
  ] as const;
  const counts = await Promise.all(queues.filter(({ show }) => show).map(async ({ view, label }) => ({
    label,
    href: `/w/${workspace.tenant.slug}/performance?view=${view}&status=action`,
    kind: view === "my" ? "task" as const : "review" as const,
    count: await db.talentReview.count({ where: formalReviewWhere(scope, view, "action") }),
  })));
  return counts.filter(({ count }) => count > 0);
}
