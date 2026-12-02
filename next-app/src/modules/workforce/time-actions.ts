"use server";

import type { PeriodState } from "@prisma/client";
import { redirect } from "next/navigation";
import { moduleEmployeeWhere } from "@/lib/module-access";
import {
  audit, bounded, canManage, canReview, check, dayField, displayMinutes, field, isUuid, ownEmployee, parseDay,
  plusDays, recordId, requiredPerson, runCommand, weekStart, type FormResult, type Tx,
} from "./common";
import { formatClock, parseClock, spanMinutes } from "./clock";
import { currentWorkDate, timeEntryFields, timeEntryMinutes, timeEntryRevision, timeEntryWindow, type TimeEntryFormResult } from "./timesheet-entries";

const weekDayLabel = new Intl.DateTimeFormat("en", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
import { timesheetListHref, type TimesheetFilters } from "./timesheet-queue";

async function timesheetToday(tx: Tx, tenantId: string) {
  const settings = await tx.organizationSettings.findUnique({ where: { tenantId }, select: { timeZone: true } });
  return currentWorkDate(settings?.timeZone ?? "UTC");
}

export async function createTimesheet(slug: string, _state: FormResult, form: FormData) {
  const result = await runCommand(slug, "time", async (tx, context) => {
    const employeeId = ownEmployee(context, "time");
    const tenantId = context.tenant.id;
    await requiredPerson(tx, context, employeeId);
    const monday = weekStart(dayField(form, "weekStart", "date in the week"));
    const today = await timesheetToday(tx, tenantId);
    check(monday <= today, "Choose a current or past week.");
    const existing = await tx.timesheet.findUnique({ where: { tenantId_employeeId_weekStart: { tenantId, employeeId, weekStart: monday } } });
    if (existing) return existing.id;
    const sheet = await tx.timesheet.create({ data: { tenantId, employeeId, weekStart: monday } });
    await audit(tx, context, "Timesheet", sheet.id, "create", "Timesheet draft opened");
    return sheet.id;
  });
  if (result.message && isUuid(result.message)) redirect(`${timesheetListHref(slug)}/${result.message}`);
  return result;
}

export async function addTimeEntry(slug: string, sheetId: string, previous: TimeEntryFormResult, form: FormData) {
  return saveTimeEntry(slug, sheetId, previous, form);
}

export async function editTimeEntry(slug: string, sheetId: string, entryId: string, revision: string, previous: TimeEntryFormResult, form: FormData) {
  return saveTimeEntry(slug, sheetId, previous, form, { entryId, revision });
}

async function saveTimeEntry(slug: string, sheetId: string, previous: TimeEntryFormResult, form: FormData, edit?: { entryId: string; revision: string }): Promise<TimeEntryFormResult> {
  const result = await runCommand(slug, "time", async (tx, context) => {
    const tenantId = context.tenant.id;
    check(isUuid(sheetId) && (!edit || isUuid(edit.entryId)), "Choose a valid time entry.");
    const sheet = await tx.timesheet.findFirst({ where: { tenantId, id: sheetId, employeeId: ownEmployee(context, "time") } });
    check(sheet && (sheet.state === "DRAFT" || sheet.state === "RETURNED"), "This timesheet cannot be edited.");
    const existing = edit ? await tx.timeEntry.findFirst({ where: { tenantId, timesheetId: sheetId, id: edit.entryId } }) : null;
    if (edit) {
      check(existing && timeEntryRevision(existing) === edit.revision, "This entry changed. Reload the page before editing it.");
    }

    // One or more ticked days (several only when adding, so one window can be applied to a whole week).
    const rawDates = [...new Set(form.getAll("date").filter((value): value is string => typeof value === "string" && value.length > 0))];
    check(rawDates.length > 0, "Tick at least one day.");
    check(!existing || rawDates.length === 1, "Choose one day for this entry.");
    check(rawDates.length <= 7, "Choose days within this timesheet.");
    const dates = rawDates.map((value) => parseDay(value)).filter((value): value is Date => Boolean(value)).sort((a, b) => a.getTime() - b.getTime());
    check(dates.length === rawDates.length, "Choose a valid work date.");
    const today = await timesheetToday(tx, tenantId);
    for (const date of dates) {
      check(date >= sheet.weekStart && date < plusDays(sheet.weekStart, 7) &&
        (date <= today || date.getTime() === existing?.date.getTime()), "Choose a current or past date within this timesheet.");
    }
    const projectId = field(form, "projectId") ? recordId(form, "projectId") : null;
    if (projectId && projectId !== existing?.projectId) {
      const project = await tx.workProject.findFirst({ where: { tenantId, id: projectId, active: true }, select: { id: true } });
      check(project, "Choose an active project or General work.");
    }
    const window = timeEntryWindow(form);
    check(window !== null, "Enter a start and finish time (for example 09:00 and 18:00) with a break shorter than the working time.");
    const activity = bounded(form, "activity", "an activity", 120, Boolean(!window)) || "General work";
    const comment = bounded(form, "comment", "a comment", 1000, false);
    const minutes = window ? window.minutes : timeEntryMinutes(form);
    check(minutes !== null, "Enter between 1 minute and 24 hours. The minutes field accepts 0–59.");

    const others = await tx.timeEntry.findMany({
      where: { tenantId, timesheetId: sheetId, ...(existing ? { id: { not: existing.id } } : {}) },
      select: { date: true, minutes: true, projectId: true, activity: true, startTime: true, endTime: true },
    });
    // Compare working windows on one timeline (minutes from the start of the week) so overnight work is handled.
    const offset = (date: Date) => Math.round((date.getTime() - sheet.weekStart.getTime()) / 60_000);
    const windows = others.flatMap((entry) => {
      const from = entry.startTime ? parseClock(entry.startTime) : null;
      const to = entry.endTime ? parseClock(entry.endTime) : null;
      return from === null || to === null ? [] : [{ from: offset(entry.date) + from, to: offset(entry.date) + from + spanMinutes(from, to) }];
    });
    for (const date of dates) {
      const sameDay = others.filter((entry) => entry.date.getTime() === date.getTime());
      if (window) {
        const from = offset(date) + window.start;
        const to = from + window.span;
        check(!windows.some((other) => other.from < to && from < other.to),
          `${weekDayLabel.format(date)} already has time recorded between these hours. Edit or remove that entry first.`);
        windows.push({ from, to });
      } else {
        check(!sameDay.some((entry) => entry.projectId === projectId && entry.activity.toLowerCase() === activity.toLowerCase()),
          "This activity is already recorded for the selected day and project. Edit the existing entry to change its hours.");
      }
      check(sameDay.reduce((sum, entry) => sum + entry.minutes, 0) + minutes <= 1440, `${weekDayLabel.format(date)} would exceed 24 hours.`);
    }
    const clock = window
      ? { startTime: window.startTime, endTime: window.endTime, breakMinutes: window.breakMinutes }
      : { startTime: null, endTime: null, breakMinutes: 0 };
    if (existing) {
      await tx.timeEntry.update({ where: { id: existing.id, tenantId, timesheetId: sheetId },
        data: { date: dates[0]!, projectId, activity, comment, minutes, ...clock } });
      await audit(tx, context, "Timesheet", sheetId, "edit_time", "Timesheet entry updated");
    } else {
      await tx.timeEntry.createMany({ data: dates.map((date) => ({ tenantId, timesheetId: sheetId, date, projectId, activity, comment, minutes, ...clock })) });
      await audit(tx, context, "Timesheet", sheetId, "record_time", `Timesheet time added for ${dates.length} day${dates.length === 1 ? "" : "s"}`);
    }
    if (window && !existing) {
      const range = `${formatClock(window.startTime)} – ${formatClock(window.endTime)}`;
      return dates.length === 1 ? `Saved ${range} on ${weekDayLabel.format(dates[0]!)} (${displayMinutes(minutes)}).`
        : `Saved ${range} on ${dates.length} days (${displayMinutes(minutes * dates.length)} in total).`;
    }
    return existing ? "Time entry updated." : "Time entry recorded.";
  }, sheetId);
  return { ...result, attempt: (previous?.attempt ?? 0) + 1, fields: result.error ? timeEntryFields(form) : undefined };
}

export async function removeTimeEntry(slug: string, sheetId: string, entryId: string, _state: FormResult, _form: FormData) {
  return runCommand(slug, "time", async (tx, context) => {
    check(isUuid(sheetId) && isUuid(entryId), "Choose a valid time entry.");
    const where = { id: entryId, tenantId: context.tenant.id, timesheetId: sheetId,
      timesheet: { employeeId: ownEmployee(context, "time"), state: { in: ["DRAFT", "RETURNED"] as PeriodState[] } } };
    const result = await tx.timeEntry.deleteMany({ where });
    check(result.count === 1, "This entry is unavailable or the timesheet is locked.");
    await audit(tx, context, "Timesheet", sheetId, "remove_time", "Timesheet entry removed");
    return "Time entry removed.";
  }, sheetId);
}

export async function changeTimesheet(
  slug: string, sheetId: string, target: "SUBMITTED" | "APPROVED" | "RETURNED", _state: FormResult, form: FormData,
) {
  return runCommand(slug, "time", async (tx, context) => {
    const tenantId = context.tenant.id;
    check(isUuid(sheetId) && ["SUBMITTED", "APPROVED", "RETURNED"].includes(target), "Choose a valid timesheet action.");
    const sheet = await tx.timesheet.findFirst({ where: { tenantId, id: sheetId }, include: { _count: { select: { entries: true } } } });
    check(sheet, "Timesheet unavailable.");
    const person = await requiredPerson(tx, context, sheet.employeeId);
    if (target === "SUBMITTED") {
      check(ownEmployee(context, "time") === person.id && (sheet.state === "DRAFT" || sheet.state === "RETURNED"), "Only the employee can submit an editable sheet.");
      check(sheet._count.entries > 0, "Add at least one time entry before submitting.");
    } else {
      check(canReview(context, "time", person) && sheet.state === "SUBMITTED", "This sheet is outside your review scope or already decided.");
      if (!canManage(context, "time")) {
        const visible = await tx.employee.findFirst({
          where: { AND: [{ id: person.id }, moduleEmployeeWhere(context, "time")] }, select: { id: true },
        });
        check(visible, "This sheet is outside your review scope or already decided.");
      }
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
  }, sheetId);
}

export async function reviewTimesheet(
  slug: string, sheetId: string, target: "APPROVED" | "RETURNED", filters: TimesheetFilters, previous: FormResult, form: FormData,
) {
  if (target !== "APPROVED" && target !== "RETURNED") return { error: "Choose a valid timesheet action." };
  const result = await changeTimesheet(slug, sheetId, target, previous, form);
  if (result.message) {
    redirect(timesheetListHref(slug, { ...filters, queue: "review" }, target === "APPROVED" ? "approved" : "returned"));
  }
  return result;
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
    check(isUuid(projectId) && typeof active === "boolean", "Choose a valid project action.");
    const result = await tx.workProject.updateMany({
      where: { tenantId: context.tenant.id, id: projectId, active: !active }, data: { active },
    });
    check(result.count === 1, "This project changed. Reload to see its status.");
    await audit(tx, context, "WorkProject", projectId, active ? "restore" : "archive", active ? "Timesheet project restored" : "Timesheet project archived");
    return active ? "Project restored." : "Project archived.";
  });
}
