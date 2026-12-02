"use server";

import { redirect } from "next/navigation";
import {
  audit, bounded, check, isUuid, isoDate, numeric, ownEmployee, periodStart, plusDays, requiredPerson, runCommand,
  type FormResult, type Tx,
} from "./common";
import { recordPunch } from "./record-punch";
import { canReviewEmployee, reviewQueueHref } from "./review-queue";

async function summarize(tx: Tx, tenantId: string, employeeId: string, start: Date) {
  const end = plusDays(start, 7);
  const actor = { tenantId, employeeId };
  const [leading, punches, trailing, adjustment] = await Promise.all([
    tx.clockEvent.findFirst({ where: { ...actor, occurredAt: { lt: start } }, orderBy: [{ occurredAt: "desc" }, { id: "desc" }] }),
    tx.clockEvent.findMany({ where: { ...actor, occurredAt: { gte: start, lt: end } }, orderBy: [{ occurredAt: "asc" }, { id: "asc" }] }),
    tx.clockEvent.findFirst({ where: { ...actor, occurredAt: { gte: end } }, orderBy: [{ occurredAt: "asc" }, { id: "asc" }] }),
    tx.attendanceAdjustment.aggregate({ where: { ...actor, weekStart: start }, _sum: { minutes: true } }),
  ]);
  let opened: Date | null = leading?.kind === "IN" ? start : null;
  let elapsed = 0;
  for (const event of punches) {
    if (event.kind === "IN") {
      opened = event.occurredAt;
    } else if (opened) {
      elapsed += event.occurredAt.getTime() - opened.getTime();
      opened = null;
    }
  }
  if (opened && trailing?.kind === "OUT") {
    elapsed += end.getTime() - opened.getTime();
    opened = null;
  }
  const rawMinutes = Math.floor(elapsed / 60_000);
  return { rawMinutes, totalMinutes: rawMinutes + (adjustment._sum.minutes ?? 0), hasOpenPunch: Boolean(opened) };
}

export async function punch(slug: string, kind: "IN" | "OUT", _state: FormResult, form: FormData) {
  return runCommand(slug, "attendance", async (tx, context) => {
    const tenantId = context.tenant.id;
    const employeeId = ownEmployee(context, "attendance");
    await requiredPerson(tx, context, employeeId);
    const event = await recordPunch(tx, { tenantId, employeeId, kind, occurredAt: new Date(), note: bounded(form, "note", "a punch note", 1000, false) });
    await audit(tx, context, "ClockEvent", event.id, kind === "IN" ? "clock_in" : "clock_out", kind === "IN" ? "Clocked in" : "Clocked out");
    return kind === "IN" ? "Clocked in." : "Clocked out.";
  });
}

export async function submitAttendance(slug: string, _state: FormResult, form: FormData) {
  return runCommand(slug, "attendance", async (tx, context) => {
    const tenantId = context.tenant.id;
    const employeeId = ownEmployee(context, "attendance");
    await requiredPerson(tx, context, employeeId);
    const start = periodStart(form);
    const now = new Date();
    check(plusDays(start, 7) <= now, "Submit attendance after the week ends on Monday at 00:00 UTC.");
    const existing = await tx.attendanceSheet.findUnique({ where: { tenantId_employeeId_weekStart: { tenantId, employeeId, weekStart: start } } });
    check(!existing || existing.state === "RETURNED", "This period already has a locked attendance sheet.");
    const summary = await summarize(tx, tenantId, employeeId, start);
    check(!summary.hasOpenPunch, "Clock out before submitting a period with an open punch.");
    check(summary.totalMinutes > 0, "The period must contain at least one minute of recorded attendance.");
    const sheet = existing
      ? await tx.attendanceSheet.update({ where: { id: existing.id }, data: {
        state: "SUBMITTED", totalMinutes: summary.totalMinutes, submittedAt: now, reviewedBy: null, reviewNote: null,
      } })
      : await tx.attendanceSheet.create({ data: { tenantId, employeeId, weekStart: start, totalMinutes: summary.totalMinutes, submittedAt: now } });
    await audit(tx, context, "AttendanceSheet", sheet.id, "submit", `Submitted ${summary.totalMinutes} minutes for the week of ${isoDate(start)}.`);
    return "Attendance sheet submitted for review.";
  });
}

export async function reviewAttendance(
  slug: string, id: string, decision: "approve" | "return" | "reopen", version: string, _state: FormResult, form: FormData,
) {
  return runCommand(slug, "attendance", async (tx, context) => {
    check(isUuid(id) && ["approve", "return", "reopen"].includes(decision), "Choose a valid attendance sheet and action.");
    const tenantId = context.tenant.id;
    const state = decision === "reopen" ? "APPROVED" : "SUBMITTED";
    const sheet = await tx.attendanceSheet.findFirst({ where: { tenantId, id, state } });
    check(sheet && await canReviewEmployee(tx, context, "attendance", sheet.employeeId),
      "This attendance sheet is unavailable or no longer in your review queue.");
    check(sheet.updatedAt.toISOString() === version, "This attendance sheet changed. Reload and try again.");
    const note = bounded(form, "note", "a review reason", 1000, decision !== "approve");
    if (decision === "approve") {
      const end = plusDays(sheet.weekStart, 7);
      check(end <= new Date(), "Approve attendance after the week closes.");
      check(sheet.submittedAt >= end, "This sheet was submitted before the week closed. Return it for a new submission.");
      const summary = await summarize(tx, tenantId, sheet.employeeId, sheet.weekStart);
      check(!summary.hasOpenPunch && summary.totalMinutes === sheet.totalMinutes, "Attendance changed. Return it for a new submission before approving.");
    }
    const updated = await tx.attendanceSheet.updateMany({ where: { tenantId, id, state, updatedAt: sheet.updatedAt },
      data: { state: decision === "approve" ? "APPROVED" : "RETURNED", reviewNote: note || null, reviewedBy: context.user.id } });
    check(updated.count === 1, "This attendance sheet changed. Reload and try again.");
    const verb = { approve: "approved", return: "returned", reopen: "reopened" }[decision];
    const snapshot = `${sheet.totalMinutes} minutes for the week of ${isoDate(sheet.weekStart)}`;
    await audit(tx, context, "AttendanceSheet", id, verb, `Attendance sheet ${verb} (${snapshot}).${note ? ` Reason: ${note}` : ""}`);
    return `Attendance sheet ${verb}.`;
  });
}

export async function decideQueuedAttendance(
  slug: string, id: string, decision: "approve" | "return", version: string, page: number, state: FormResult, form: FormData,
) {
  if (decision !== "approve" && decision !== "return") return { error: "Choose a review decision." };
  const result = await reviewAttendance(slug, id, decision, version, state, form);
  if (result.error) return result;
  redirect(reviewQueueHref(`/w/${slug}/attendance`, page, undefined, decision === "approve" ? "approved" : "returned"));
}

export async function adjustAttendance(slug: string, id: string, _state: FormResult, form: FormData) {
  return runCommand(slug, "attendance", async (tx, context) => {
    check(isUuid(id), "Choose a valid attendance sheet.");
    const tenantId = context.tenant.id;
    const sheet = await tx.attendanceSheet.findFirst({ where: { tenantId, id, state: "RETURNED" } });
    check(sheet, "Return this attendance sheet before recording a correction.");
    check(await canReviewEmployee(tx, context, "attendance", sheet.employeeId), "This attendance sheet is outside your review scope.");
    // Corrections are entered as add/remove plus hours and minutes; older forms sent signed minutes.
    let minutes: number;
    if (form.has("hours")) {
      const size = numeric(form, "hours", "hours", 0, 24) * 60 + numeric(form, "extraMinutes", "minutes", 0, 59);
      check(size > 0 && size <= 1440, "Enter a correction between 1 minute and 24 hours.");
      minutes = form.get("direction") === "remove" ? -size : size;
    } else {
      minutes = numeric(form, "minutes", "a correction in minutes", -1440, 1440);
      check(minutes !== 0, "Enter a nonzero correction.");
    }
    const summary = await summarize(tx, tenantId, sheet.employeeId, sheet.weekStart);
    check(summary.totalMinutes + minutes >= 0, "The adjustment cannot result in a negative period total.");
    await tx.attendanceAdjustment.create({ data: {
      tenantId, employeeId: sheet.employeeId, weekStart: sheet.weekStart, minutes, createdBy: context.user.id,
      reason: bounded(form, "note", "a correction reason", 1000),
    } });
    await audit(tx, context, "AttendanceSheet", id, "adjust", "Attendance adjustment recorded");
    return "Adjustment recorded. The employee can resubmit the sheet.";
  });
}
