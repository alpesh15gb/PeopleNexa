"use server";

import type { LeaveState } from "@prisma/client";
import { redirect } from "next/navigation";
import type { WorkspaceContext } from "@/lib/access";
import {
  audit, bounded, canManage, canSubmit, check, dayField, dayMs, field, isUuid, isoDate, numeric,
  ownEmployee, plusDays, recordId, requiredPerson, runCommand, type FormResult, type Tx,
} from "./common";
import { canReviewEmployee, reviewQueueHref } from "./review-queue";

const countable: LeaveState[] = ["PENDING", "APPROVED"];

async function ledger(
  tx: Tx, context: WorkspaceContext, request: { id: string; employeeId: string; typeId: string },
  segments: { date: Date; minutes: number }[], kind: "USE" | "REVERSAL",
) {
  const years = new Map<number, number>();
  for (const item of segments) {
    const year = item.date.getUTCFullYear();
    years.set(year, (years.get(year) ?? 0) + item.minutes);
  }
  for (const [year, minutes] of years) {
    const delta = kind === "USE" ? -minutes : minutes;
    const data = { tenantId: context.tenant.id, requestId: request.id, employeeId: request.employeeId, typeId: request.typeId, year, delta, kind };
    await tx.leaveLedgerEntry.upsert({
      where: { tenantId_requestId_year_kind: { tenantId: context.tenant.id, requestId: request.id, year, kind } },
      create: data,
      update: { delta: { increment: delta } },
    });
  }
}

export async function submitLeave(slug: string, _state: FormResult, form: FormData) {
  return runCommand(slug, "leave", async (tx, context) => {
    const tenantId = context.tenant.id;
    const assigned = field(form, "employeeId");
    const employeeId = assigned && canManage(context, "leave") ? recordId(form, "employeeId") : ownEmployee(context, "leave");
    check(!assigned || (canManage(context, "leave") && employeeId !== context.membership.employeeId),
      "Use Apply for your own leave. Only authorized staff can assign leave for another employee.");
    await requiredPerson(tx, context, employeeId);
    const typeId = recordId(form, "typeId");
    const type = await tx.leaveType.findFirst({ where: { tenantId, id: typeId, active: true } });
    check(type, "Choose an active leave type.");
    const start = dayField(form, "startDate", "first day");
    const end = dayField(form, "endDate", "last day");
    check(end >= start && end.getTime() - start.getTime() <= 366 * dayMs, "Choose a period of up to 367 calendar days.");
    const half = field(form, "duration") === "HALF";
    check(!half || (type.allowHalfDays && isoDate(start) === isoDate(end)), "A half day must be a single date (make the first and last day the same), and the leave type must allow half days.");
    const comment = bounded(form, "comment", "a comment", 1000, false);
    const holidays = new Set((await tx.workforceHoliday.findMany({
      where: { tenantId, date: { gte: start, lte: end } }, select: { date: true },
    })).map((holiday) => isoDate(holiday.date)));
    const segments = [];
    for (let date = start; date <= end; date = plusDays(date, 1)) {
      if ([0, 6].includes(date.getUTCDay()) || holidays.has(isoDate(date))) continue;
      segments.push({ date, minutes: half ? 240 : 480 });
    }
    check(segments.length > 0, "Choose a period containing at least one working day.");
    const overlaps = await tx.leaveSegment.findFirst({
      where: { tenantId, date: { in: segments.map((segment) => segment.date) }, state: { in: countable }, request: { employeeId } },
      select: { id: true },
    });
    check(!overlaps, "The employee already has pending or approved leave on one of those days.");
    const byYear = new Map<number, number>();
    for (const segment of segments) {
      const year = segment.date.getUTCFullYear();
      byYear.set(year, (byYear.get(year) ?? 0) + segment.minutes);
    }
    for (const [year, minutes] of byYear) {
      const annual = await tx.leaveEntitlement.findUnique({ where: { tenantId_employeeId_typeId_year: { tenantId, employeeId, typeId, year } } });
      const usage = await tx.leaveSegment.aggregate({
        where: {
          tenantId,
          date: { gte: new Date(Date.UTC(year, 0, 1)), lt: new Date(Date.UTC(year + 1, 0, 1)) },
          state: { in: countable },
          request: { employeeId, typeId },
        },
        _sum: { minutes: true },
      });
      check((annual?.annualMinutes ?? type.annualMinutes) - (usage._sum.minutes ?? 0) >= minutes, `There is insufficient ${type.name} balance for ${year}.`);
    }
    const state: LeaveState = assigned ? "APPROVED" : "PENDING";
    const request = await tx.leaveRequest.create({
      data: {
        tenantId, employeeId, typeId, startDate: start, endDate: end, comment, state,
        reviewerId: assigned ? context.user.id : null,
        segments: { createMany: { data: segments.map((segment) => ({ ...segment, state })) } },
      },
      select: { id: true, employeeId: true, typeId: true },
    });
    if (assigned) await ledger(tx, context, request, segments, "USE");
    await audit(tx, context, "LeaveRequest", request.id, assigned ? "assign" : "submit", assigned ? "Leave assigned" : "Leave request submitted");
    return assigned ? "Leave assigned and recorded in the employee’s balance." : "Leave request submitted for review.";
  });
}

export async function decideLeave(
  slug: string, id: string, target: "APPROVED" | "REJECTED" | "CANCELLED", segmentId: string | null,
  _state: FormResult, form: FormData,
) {
  return runCommand(slug, "leave", async (tx, context) => {
    check(isUuid(id) && ["APPROVED", "REJECTED", "CANCELLED"].includes(target) && (!segmentId || isUuid(segmentId)),
      "Choose a valid leave request and action.");
    const tenantId = context.tenant.id;
    const request = await tx.leaveRequest.findFirst({ where: { tenantId, id }, include: { segments: true } });
    check(request, target === "CANCELLED" ? "This request cannot be cancelled." : "This leave request is unavailable or already decided.");
    const own = request.employeeId === context.membership.employeeId && canSubmit(context, "leave");
    const review = target === "CANCELLED" && own ? false : await canReviewEmployee(tx, context, "leave", request.employeeId);
    const comment = bounded(form, "decision", "a decision note", 1000, false);
    if (target === "CANCELLED") {
      check((own || review) && (request.state === "PENDING" || request.state === "APPROVED"), "This request cannot be cancelled.");
      const approved = request.segments.filter((segment) => segment.state === "APPROVED");
      await ledger(tx, context, request, approved, "REVERSAL");
      await tx.leaveSegment.updateMany({ where: { tenantId, requestId: id, state: { in: countable } }, data: { state: target } });
      await tx.leaveRequest.updateMany({ where: { tenantId, id }, data: { state: target, decision: comment, reviewerId: context.user.id } });
    } else {
      check(review && request.state === "PENDING", "This leave request is unavailable or already decided.");
      const affected = request.segments.filter((segment) => segment.state === "PENDING" && (!segmentId || segment.id === segmentId));
      check(affected.length, "Those leave dates are already decided.");
      await tx.leaveSegment.updateMany({ where: { tenantId, id: { in: affected.map((segment) => segment.id) }, state: "PENDING" }, data: { state: target } });
      if (target === "APPROVED") await ledger(tx, context, request, affected, "USE");
      const chosen = new Set(affected.map((segment) => segment.id));
      const states = request.segments.map((segment) => chosen.has(segment.id) ? target : segment.state);
      const outcome = states.includes("PENDING") ? "PENDING" : states.includes("APPROVED") ? "APPROVED" : "REJECTED";
      await tx.leaveRequest.updateMany({ where: { tenantId, id }, data: { state: outcome, decision: comment, reviewerId: context.user.id } });
    }
    const verb = target === "APPROVED" ? "approved" : target === "REJECTED" ? "rejected" : "cancelled";
    await audit(tx, context, "LeaveRequest", id, verb, segmentId ? `Leave day ${verb}` : `Leave request ${verb}`);
    return segmentId ? `Leave day ${verb}.` : `Leave request ${verb}.`;
  });
}

export async function decideQueuedLeave(
  slug: string, id: string, target: "APPROVED" | "REJECTED", page: number, state: FormResult, form: FormData,
) {
  if (target !== "APPROVED" && target !== "REJECTED") return { error: "Choose a review decision." };
  const result = await decideLeave(slug, id, target, null, state, form);
  if (result.error) return result;
  redirect(reviewQueueHref(`/w/${slug}/leave`, page, undefined, target === "APPROVED" ? "approved" : "rejected"));
}

export async function createLeaveType(slug: string, _state: FormResult, form: FormData) {
  return runCommand(slug, "leave", async (tx, context) => {
    check(canManage(context, "leave"), "You cannot configure leave types.");
    const name = bounded(form, "name", "a leave type name", 80);
    const annualMinutes = numeric(form, "days", "annual working days", 0, 366) * 480;
    const item = await tx.leaveType.create({ data: { tenantId: context.tenant.id, name, annualMinutes, allowHalfDays: form.get("allowHalfDays") === "on" } });
    await audit(tx, context, "LeaveType", item.id, "create", "Leave type configured");
    return "Leave type added.";
  });
}

export async function setEntitlement(slug: string, _state: FormResult, form: FormData) {
  return runCommand(slug, "leave", async (tx, context) => {
    check(canManage(context, "leave"), "You cannot allocate leave.");
    const tenantId = context.tenant.id;
    const employeeId = recordId(form, "employeeId");
    await requiredPerson(tx, context, employeeId);
    const typeId = recordId(form, "typeId");
    const type = await tx.leaveType.findFirst({ where: { tenantId, id: typeId } });
    check(type, "Leave type unavailable.");
    const year = numeric(form, "year", "a year", 2000, 2100);
    const annualMinutes = numeric(form, "days", "working days", 0, 366) * 480;
    const used = await tx.leaveSegment.aggregate({
      where: { tenantId, date: { gte: new Date(Date.UTC(year, 0, 1)), lt: new Date(Date.UTC(year + 1, 0, 1)) },
        state: { in: countable }, request: { employeeId, typeId } },
      _sum: { minutes: true },
    });
    check((used._sum.minutes ?? 0) <= annualMinutes, "The allowance must cover existing approved and pending leave.");
    const item = await tx.leaveEntitlement.upsert({
      where: { tenantId_employeeId_typeId_year: { tenantId, employeeId, typeId, year } },
      create: { tenantId, employeeId, typeId, year, annualMinutes },
      update: { annualMinutes },
    });
    await audit(tx, context, "LeaveEntitlement", item.id, "allocate", "Employee leave allowance configured");
    return "Employee leave allowance saved.";
  });
}

export async function addHoliday(slug: string, _state: FormResult, form: FormData) {
  return runCommand(slug, "leave", async (tx, context) => {
    check(canManage(context, "leave"), "You cannot edit holidays.");
    const date = dayField(form, "date", "holiday date");
    const name = bounded(form, "name", "a holiday name", 100);
    const item = await tx.workforceHoliday.create({ data: { tenantId: context.tenant.id, date, name } });
    await audit(tx, context, "WorkforceHoliday", item.id, "create", "Holiday added");
    return "Holiday added for future requests.";
  });
}
