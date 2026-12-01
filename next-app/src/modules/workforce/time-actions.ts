"use server";

import type { PeriodState } from "@prisma/client";
import {
  audit, bounded, canManage, canReview, check, dayField, field, numeric, ownEmployee, periodStart,
  plusDays, recordId, requiredPerson, runCommand, type FormResult,
} from "./common";

export async function createTimesheet(slug: string, _state: FormResult, form: FormData) {
  return runCommand(slug, "time", async (tx, context) => {
    const employeeId = ownEmployee(context, "time");
    const tenantId = context.tenant.id;
    await requiredPerson(tx, context, employeeId);
    const monday = periodStart(form);
    check(monday <= new Date(), "Choose a current or past week.");
    const existing = await tx.timesheet.findUnique({ where: { tenantId_employeeId_weekStart: { tenantId, employeeId, weekStart: monday } } });
    check(!existing, "You already have a timesheet for that week. Open it in the list below.");
    const sheet = await tx.timesheet.create({ data: { tenantId, employeeId, weekStart: monday } });
    await audit(tx, context, "Timesheet", sheet.id, "create", "Timesheet draft opened");
    return "Draft created. Open it below to add your hours.";
  });
}

export async function addTimeEntry(slug: string, sheetId: string, _state: FormResult, form: FormData) {
  return runCommand(slug, "time", async (tx, context) => {
    const tenantId = context.tenant.id;
    const sheet = await tx.timesheet.findFirst({ where: { tenantId, id: sheetId, employeeId: ownEmployee(context, "time") } });
    check(sheet && (sheet.state === "DRAFT" || sheet.state === "RETURNED"), "This timesheet cannot be edited.");
    const date = dayField(form, "date", "work date");
    check(date >= sheet.weekStart && date < plusDays(sheet.weekStart, 7) && date <= new Date(), "Choose a current or past date within this timesheet.");
    const projectId = field(form, "projectId") ? recordId(form, "projectId") : null;
    if (projectId) {
      const project = await tx.workProject.findFirst({ where: { tenantId, id: projectId, active: true }, select: { id: true } });
      check(project, "Choose an active project or a common activity.");
    }
    const activity = bounded(form, "activity", "an activity", 120);
    const comment = bounded(form, "comment", "a comment", 1000, false);
    const minutes = numeric(form, "minutes", "minutes worked", 1, 1440);
    const previous = await tx.timeEntry.findMany({ where: { tenantId, timesheetId: sheetId, date }, select: { minutes: true, projectId: true, activity: true } });
    check(!previous.some((entry) => entry.projectId === projectId && entry.activity.toLowerCase() === activity.toLowerCase()), "An entry already exists for this day and activity. Remove it before replacing it.");
    check(previous.reduce((sum, entry) => sum + entry.minutes, 0) + minutes <= 1440, "One day cannot contain more than 24 hours.");
    await tx.timeEntry.create({ data: { tenantId, timesheetId: sheetId, date, projectId, activity, comment, minutes } });
    await audit(tx, context, "Timesheet", sheetId, "record_time", "Timesheet entry added");
    return "Time entry recorded.";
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
      check(sheet._count.entries > 0, "Add at least one time entry before submitting.");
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
