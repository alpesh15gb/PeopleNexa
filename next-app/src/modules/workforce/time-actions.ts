"use server";

import type { PeriodState } from "@prisma/client";
import { redirect } from "next/navigation";
import { formatClock, parseClock, spanMinutes } from "./clock";
import {
  audit, bounded, canManage, canReview, check, displayMinutes, field, numeric, ownEmployee, parseDay, periodStart,
  plusDays, recordId, requiredPerson, runCommand, type FormResult,
} from "./common";

export async function createTimesheet(slug: string, _state: FormResult, form: FormData) {
  let sheetId = "";
  const result = await runCommand(slug, "time", async (tx, context) => {
    const employeeId = ownEmployee(context, "time");
    const tenantId = context.tenant.id;
    await requiredPerson(tx, context, employeeId);
    const monday = periodStart(form);
    check(monday <= new Date(), "Choose the current week or an earlier one.");
    const existing = await tx.timesheet.findUnique({ where: { tenantId_employeeId_weekStart: { tenantId, employeeId, weekStart: monday } } });
    if (existing) {
      sheetId = existing.id;
      return "Opening your existing timesheet for that week.";
    }
    const sheet = await tx.timesheet.create({ data: { tenantId, employeeId, weekStart: monday } });
    sheetId = sheet.id;
    await audit(tx, context, "Timesheet", sheet.id, "create", "Timesheet draft opened");
    return "Timesheet created.";
  });
  // Take the employee straight to the week so they can start entering hours.
  if (sheetId && !result.error) redirect(`/w/${slug}/time/${sheetId}`);
  return result;
}

const weekDay = new Intl.DateTimeFormat("en", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

export async function addTimeEntry(slug: string, sheetId: string, _state: FormResult, form: FormData) {
  return runCommand(slug, "time", async (tx, context) => {
    const tenantId = context.tenant.id;
    const sheet = await tx.timesheet.findFirst({ where: { tenantId, id: sheetId, employeeId: ownEmployee(context, "time") } });
    check(sheet && (sheet.state === "DRAFT" || sheet.state === "RETURNED"), "This timesheet cannot be edited.");

    const rawDates = [...new Set(form.getAll("date").filter((value): value is string => typeof value === "string"))];
    check(rawDates.length > 0, "Tick at least one day.");
    const dates = rawDates.map((value) => parseDay(value)).sort((a, b) => (a?.getTime() ?? 0) - (b?.getTime() ?? 0));
    const weekEnd = plusDays(sheet.weekStart, 7);
    const today = new Date();
    for (const date of dates) {
      check(date && date >= sheet.weekStart && date < weekEnd, "Choose days within this timesheet's week.");
      check(date <= today, "You can't record time for a future day.");
    }

    const startTime = field(form, "startTime");
    const endTime = field(form, "endTime");
    const start = parseClock(startTime);
    const end = parseClock(endTime);
    check(start !== null, "Enter the time you started, for example 09:00.");
    check(end !== null, "Enter the time you finished, for example 18:00.");
    check(start !== end, "The finish time must be different from the start time.");
    const span = spanMinutes(start, end);
    const breakMinutes = numeric(form, "breakMinutes", "a break length in minutes", 0, 720);
    const minutes = span - breakMinutes;
    check(minutes > 0, "The break is as long as the working time. Shorten the break or change the times.");

    const projectId = field(form, "projectId") ? recordId(form, "projectId") : null;
    if (projectId) {
      const project = await tx.workProject.findFirst({ where: { tenantId, id: projectId, active: true }, select: { id: true } });
      check(project, "Choose an active project or General work.");
    }
    const activity = bounded(form, "activity", "a short description", 120, false) || "General work";
    const comment = bounded(form, "comment", "a comment", 1000, false);

    // Compare working windows on one timeline (minutes from the start of the week) so overnight work is handled too.
    const existing = await tx.timeEntry.findMany({ where: { tenantId, timesheetId: sheetId } });
    const offset = (date: Date) => Math.round((date.getTime() - sheet.weekStart.getTime()) / 60_000);
    const windows = existing.flatMap((entry) => {
      const from = entry.startTime ? parseClock(entry.startTime) : null;
      const to = entry.endTime ? parseClock(entry.endTime) : null;
      return from === null || to === null ? [] : [{ date: entry.date, from: offset(entry.date) + from, to: offset(entry.date) + from + spanMinutes(from, to) }];
    });
    for (const date of dates as Date[]) {
      const from = offset(date) + start;
      const to = from + span;
      const clash = windows.find((window) => window.from < to && from < window.to);
      check(!clash, `${weekDay.format(date)} already has time recorded between these hours. Remove that entry first or choose different times.`);
      const dayTotal = existing.filter((entry) => entry.date.getTime() === date.getTime()).reduce((sum, entry) => sum + entry.minutes, 0);
      check(dayTotal + minutes <= 1440, `${weekDay.format(date)} would exceed 24 hours.`);
      windows.push({ date, from, to });
    }

    await tx.timeEntry.createMany({ data: (dates as Date[]).map((date) => ({
      tenantId, timesheetId: sheetId, date, projectId, activity, comment, minutes, startTime, endTime, breakMinutes,
    })) });
    await audit(tx, context, "Timesheet", sheetId, "record_time", `Timesheet time added for ${dates.length} day${dates.length === 1 ? "" : "s"}`);
    const range = `${formatClock(startTime)} – ${formatClock(endTime)}`;
    return dates.length === 1
      ? `Saved ${range} on ${weekDay.format(dates[0]!)} (${displayMinutes(minutes)}).`
      : `Saved ${range} on ${dates.length} days (${displayMinutes(minutes * dates.length)} in total).`;
  });
}

export async function removeTimeEntry(slug: string, sheetId: string, entryId: string, _state: FormResult, _form: FormData) {
  return runCommand(slug, "time", async (tx, context) => {
    const where = { id: entryId, tenantId: context.tenant.id, timesheetId: sheetId,
      timesheet: { employeeId: ownEmployee(context, "time"), state: { in: ["DRAFT", "RETURNED"] as PeriodState[] } } };
    const result = await tx.timeEntry.deleteMany({ where });
    check(result.count === 1, "This entry is unavailable or the timesheet is locked.");
    await audit(tx, context, "Timesheet", sheetId, "remove_time", "Timesheet entry removed");
    return "Time entry removed.";
  });
}

export async function changeTimesheet(
  slug: string, sheetId: string, target: "SUBMITTED" | "APPROVED" | "RETURNED", _state: FormResult, form: FormData,
) {
  return runCommand(slug, "time", async (tx, context) => {
    const tenantId = context.tenant.id;
    const sheet = await tx.timesheet.findFirst({ where: { tenantId, id: sheetId }, include: { _count: { select: { entries: true } } } });
    check(sheet, "Timesheet unavailable.");
    const person = await requiredPerson(tx, context, sheet.employeeId);
    if (target === "SUBMITTED") {
      check(ownEmployee(context, "time") === person.id && (sheet.state === "DRAFT" || sheet.state === "RETURNED"), "Only the employee can submit an editable sheet.");
      check(sheet._count.entries > 0, "Add your working hours for at least one day before submitting.");
    } else {
      check(canReview(context, "time", person) && sheet.state === "SUBMITTED", "This sheet is outside your review scope or already decided.");
    }
    const note = bounded(form, "note", "a review note", 1000, target === "RETURNED");
    const result = await tx.timesheet.updateMany({ where: { tenantId, id: sheetId, state: sheet.state },
      data: { state: target, reviewNote: note || null,
        reviewedBy: target === "SUBMITTED" ? null : context.user.id,
        submittedAt: target === "SUBMITTED" ? new Date() : sheet.submittedAt } });
    check(result.count === 1, "The timesheet changed. Reload and try again.");
    const verb = target === "SUBMITTED" ? "submitted" : target === "APPROVED" ? "approved" : "returned";
    await audit(tx, context, "Timesheet", sheetId, verb, `Timesheet ${verb}`);
    return `Timesheet ${verb}.`;
  });
}

export async function createProject(slug: string, _state: FormResult, form: FormData) {
  return runCommand(slug, "time", async (tx, context) => {
    check(canManage(context, "time"), "You cannot configure projects.");
    const name = bounded(form, "name", "a project name", 120);
    const record = await tx.workProject.create({ data: { tenantId: context.tenant.id, name } });
    await audit(tx, context, "WorkProject", record.id, "create", "Timesheet project added");
    return "Project added.";
  });
}

export async function setProjectActive(slug: string, projectId: string, active: boolean, _state: FormResult, _form: FormData) {
  return runCommand(slug, "time", async (tx, context) => {
    check(canManage(context, "time"), "You cannot configure projects.");
    const changed = await tx.workProject.updateMany({ where: { tenantId: context.tenant.id, id: projectId }, data: { active } });
    check(changed.count === 1, "This project is unavailable.");
    await audit(tx, context, "WorkProject", projectId, active ? "activate" : "deactivate", active ? "Timesheet project reactivated" : "Timesheet project hidden from new entries");
    return active ? "Project is available for time entries again." : "Project hidden from new time entries. Existing hours keep it.";
  });
}
