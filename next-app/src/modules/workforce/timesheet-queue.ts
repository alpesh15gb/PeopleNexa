import "server-only";
import type { Prisma } from "@prisma/client";
import { can, hasTenantGrant, type WorkspaceContext } from "@/lib/access";
import { db } from "@/lib/db";
import { canManage, canReview, isoDate, parseDay, readStaff, weekStart, type StaffMember } from "./common";

export type TimesheetStatus = "SUBMITTED" | "RETURNED" | "APPROVED" | "ALL";
export type TimesheetDecision = "approved" | "returned";

export type TimesheetFilters = {
  queue?: "review";
  status: TimesheetStatus;
  week?: string;
  page: number;
};

export function readTimesheetFilters(query: Record<string, unknown>): TimesheetFilters {
  const day = typeof query.week === "string" ? parseDay(query.week) : null;
  return {
    queue: query.queue === "review" ? "review" : undefined,
    status: query.status === "APPROVED" || query.status === "RETURNED" || query.status === "ALL" ? query.status : "SUBMITTED",
    week: day ? isoDate(weekStart(day)) : undefined,
    page: typeof query.page === "string" && /^[1-9]\d{0,8}$/.test(query.page) ? Number(query.page) : 1,
  };
}

export function timesheetQuery(filters?: TimesheetFilters, decision?: TimesheetDecision) {
  const params = new URLSearchParams();
  if (filters?.queue) params.set("queue", filters.queue);
  if (filters?.queue && filters.status !== "SUBMITTED") params.set("status", filters.status);
  if (filters?.queue && filters.week) params.set("week", filters.week);
  if (filters && filters.page > 1) params.set("page", String(filters.page));
  if (decision) params.set("decision", decision);
  return params;
}

export function timesheetListHref(slug: string, filters?: TimesheetFilters, decision?: TimesheetDecision) {
  const query = timesheetQuery(filters, decision).toString();
  return `/w/${encodeURIComponent(slug)}/time${query ? `?${query}` : ""}`;
}

export function canReviewTimesheets(workspace: WorkspaceContext) {
  return canManage(workspace, "time") || hasTenantGrant(workspace, "time", "approve") ||
    Boolean(workspace.membership.employeeId && workspace.membership.role.grants.some((grant) =>
      grant.resource === "time" && grant.action === "approve" && grant.scope === "DIRECT_REPORTS"));
}

export function timesheetReviewWhere(workspace: WorkspaceContext, visibleStaff: readonly StaffMember[]): Prisma.TimesheetWhereInput {
  return {
    tenantId: workspace.tenant.id,
    employeeId: { in: visibleStaff.filter((person) => canReview(workspace, "time", person)).map(({ id }) => id) },
    state: "SUBMITTED",
  };
}

export async function timesheetReviewCount(workspace: WorkspaceContext) {
  if ((!can(workspace, "time", "read") && !canManage(workspace, "time")) || !canReviewTimesheets(workspace)) return 0;
  const staff = await readStaff(workspace, "time");
  return db.timesheet.count({ where: timesheetReviewWhere(workspace, staff) });
}
