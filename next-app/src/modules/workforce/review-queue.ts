import "server-only";

import type { Prisma } from "@prisma/client";
import { can, type WorkspaceContext } from "@/lib/access";
import { moduleEmployeeWhere } from "@/lib/module-access";
import { canManage, canReview, isUuid, readStaff, staffSelect, type StaffMember, type Tx } from "./common";

type ReviewModule = "leave" | "attendance";
export type ReviewSearch = Record<string, string | string[] | undefined>;
export const reviewPageSize = 20;

function canOpenWorkforceReview(context: WorkspaceContext, module: ReviewModule) {
  return canManage(context, module) || (can(context, module, "read") && can(context, module, "approve"));
}

export async function workforceReviewStaff(context: WorkspaceContext, module: ReviewModule) {
  if (!canOpenWorkforceReview(context, module)) return [];
  const staff = await readStaff(context, module);
  return staff.filter((person) => canReview(context, module, person));
}

export async function canReviewEmployee(tx: Tx, context: WorkspaceContext, module: ReviewModule, employeeId: string) {
  if (!canOpenWorkforceReview(context, module)) return false;
  const person = await tx.employee.findFirst({
    where: {
      id: employeeId,
      tenantId: context.tenant.id,
      AND: canManage(context, module) ? undefined : moduleEmployeeWhere(context, module),
    },
    select: staffSelect,
  });
  return canReview(context, module, person ?? undefined);
}

export function pendingLeaveReview(tenantId: string, staff: StaffMember[]): Prisma.LeaveRequestWhereInput {
  return {
    tenantId,
    employeeId: { in: staff.map(({ id }) => id) },
    state: "PENDING",
    segments: { some: { tenantId, state: "PENDING" } },
  };
}

export function pendingAttendanceReview(tenantId: string, staff: StaffMember[]): Prisma.AttendanceSheetWhereInput {
  return { tenantId, employeeId: { in: staff.map(({ id }) => id) }, state: "SUBMITTED" };
}

export function reviewPage(value: ReviewSearch["page"]) {
  return typeof value === "string" && /^[1-9]\d{0,7}$/.test(value) ? Number(value) : 1;
}

export function reviewItem(value: ReviewSearch["item"]) {
  return typeof value === "string" && isUuid(value) ? value : null;
}

export function reviewQueueHref(path: string, page = 1, item?: string, notice?: string) {
  const query = new URLSearchParams({ queue: "review" });
  if (page > 1) query.set("page", String(page));
  if (item) query.set("item", item);
  if (notice) query.set("notice", notice);
  return `${path}?${query}`;
}
