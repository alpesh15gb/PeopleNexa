import type { TalentGoalState } from "@prisma/client";
import { goalStates } from "./goal-lifecycle";
import { validId } from "./server";

export type GoalFilters = {
  employee?: string;
  kind?: "goals" | "okrs";
  view?: "mine" | "team";
  review?: boolean;
  status?: TalentGoalState;
  period?: string;
  timing?: "overdue";
  search?: string;
  page?: number;
};

export function readGoalPage(value: unknown) {
  return typeof value === "string" && /^[1-9]\d{0,8}$/.test(value) ? Number(value) : 1;
}

export function readGoalFilters(input: Record<string, unknown>): GoalFilters {
  return {
    employee: typeof input.employee === "string" && validId(input.employee) ? input.employee.toLowerCase() : undefined,
    kind: input.type === "goals" || input.type === "okrs" ? input.type : undefined,
    view: input.view === "mine" || input.view === "team" ? input.view : undefined,
    review: input.queue === "review",
    status: typeof input.status === "string" && goalStates.some((state) => state === input.status) ? input.status as TalentGoalState : undefined,
    period: input.period === "none" || typeof input.period === "string" && validId(input.period) ? input.period.toLowerCase() : undefined,
    timing: input.timing === "overdue" ? input.timing : undefined,
    search: typeof input.q === "string" && input.q.trim() ? input.q.trim().slice(0, 80) : undefined,
    page: readGoalPage(input.page),
  };
}

export function goalQuery({ employee, kind, view, review, status, period, timing, search, page }: GoalFilters) {
  const query = new URLSearchParams();
  if (employee) query.set("employee", employee);
  if (kind) query.set("type", kind);
  if (view && !review) query.set("view", view);
  if (review) query.set("queue", "review");
  if (status && !review) query.set("status", status);
  if (period) query.set("period", period);
  if (timing) query.set("timing", timing);
  if (search) query.set("q", search);
  if (page && page > 1) query.set("page", String(page));
  return query;
}

export function goalReturnQuery(form: FormData) {
  return goalQuery(readGoalFilters({
    employee: form.get("employee filter"),
    type: form.get("goal filter"),
    view: form.get("goal view"),
    queue: form.get("goal queue"),
    status: form.get("goal status filter"),
    period: form.get("goal period filter"),
    timing: form.get("goal timing filter"),
    q: form.get("goal search filter"),
    page: form.get("goal page"),
  }));
}
