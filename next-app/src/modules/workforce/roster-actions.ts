"use server";

import type { RosterState } from "@prisma/client";
import type { WorkspaceContext } from "@/lib/access";
import { parseClock } from "./clock";
import { audit, bounded, canManage, check, field, isoDate, numeric, parseDay, periodStart, plusDays, recordId, requiredPerson, runCommand, type FormResult, type Tx } from "./common";
import { dayBoundary, localDate, slots } from "./roster-time";

const blocking: RosterState[] = ["DRAFT", "PUBLISHED"];
const tzSelect = { timeZone: true } as const;

async function workspaceZone(tx: Tx, context: WorkspaceContext) {
  const settings = await tx.organizationSettings.findUnique({ where: { tenantId: context.tenant.id }, select: tzSelect });
  return settings?.timeZone ?? "UTC";
}

async function ensureAvailable(tx: Tx, tenantId: string, employeeId: string, startAt: Date, endAt: Date, timeZone: string, shiftId?: string) {
  const conflicts = await tx.rosterShift.findFirst({
    where: { tenantId, employeeId, state: { in: blocking }, startAt: { lt: endAt }, endAt: { gt: startAt },
      ...(shiftId ? { id: { not: shiftId } } : {}) }, select: { id: true },
  });
  check(!conflicts, "The employee already has an overlapping shift.");
  const startDate = parseDay(localDate(startAt, timeZone))!;
  const endDate = parseDay(localDate(new Date(endAt.getTime() - 1), timeZone))!;
  const leave = await tx.leaveSegment.findFirst({
    where: { tenantId, date: { gte: startDate, lte: endDate }, state: "APPROVED", request: { employeeId } },
    select: { id: true },
  });
  check(!leave, "The employee has approved leave during this shift.");
}

/** A shift is entered as one date plus start and finish times; a finish at or before the start ends the next day. */
function shiftClock(form: FormData) {
  const day = parseDay(field(form, "shiftDate"));
  check(day, "Choose the date the shift starts.");
  const start = field(form, "startTime");
  const end = field(form, "endTime");
  const from = parseClock(start);
  const to = parseClock(end);
  check(from !== null && to !== null, "Enter a start and finish time, for example 09:00 and 18:00.");
  check(from !== to, "The finish time must be different from the start time.");
  const endDay = to < from ? plusDays(day, 1) : day;
  return { startAt: `${isoDate(day)}T${start}`, endAt: `${isoDate(endDay)}T${end}` };
}

function scheduleInstant(form: FormData, fieldName: string, timeZone: string, value: string) {
  const possibilities = slots(value, timeZone);
  check(possibilities.length, "Choose a valid local start and end time. A clock change can skip some times.");
  return field(form, `${fieldName}Occurrence`) === "later" ? possibilities[possibilities.length - 1] : possibilities[0];
}

export async function createShift(slug: string, _state: FormResult, form: FormData) {
  return runCommand(slug, "roster", async (tx, context) => {
    check(canManage(context, "roster"), "You cannot schedule employees.");
    const tenantId = context.tenant.id;
    const employeeId = recordId(form, "employeeId");
    await requiredPerson(tx, context, employeeId);
    const active = await tx.employee.findFirst({ where: { tenantId, id: employeeId, status: { not: "INACTIVE" } }, select: { id: true } });
    check(active, "Choose an active employee.");
    const timeZone = await workspaceZone(tx, context);
    const clock = shiftClock(form);
    const startAt = scheduleInstant(form, "startAt", timeZone, clock.startAt);
    const endAt = scheduleInstant(form, "endAt", timeZone, clock.endAt);
    const duration = Math.floor((endAt.getTime() - startAt.getTime()) / 60_000);
    const breakMinutes = numeric(form, "breakMinutes", "break minutes", 0, 720);
    check(duration > breakMinutes && duration <= 1440, "The break is longer than the shift. Shorten the break or change the times.");
    await ensureAvailable(tx, tenantId, employeeId, startAt, endAt, timeZone);
    const shift = await tx.rosterShift.create({ data: {
      tenantId, employeeId, timeZone, startAt, endAt, breakMinutes,
      label: bounded(form, "label", "a shift label", 100),
      location: bounded(form, "location", "a location", 100),
      notes: bounded(form, "notes", "notes", 1000, false),
    } });
    await audit(tx, context, "RosterShift", shift.id, "create", "Draft roster shift created");
    return "Draft saved. Publish it when the schedule is ready.";
  });
}

export async function publishWeek(slug: string, _state: FormResult, form: FormData) {
  return runCommand(slug, "roster", async (tx, context) => {
    check(canManage(context, "roster"), "You cannot publish shifts.");
    const tenantId = context.tenant.id;
    const start = periodStart(form);
    const timeZone = await workspaceZone(tx, context);
    const shifts = await tx.rosterShift.findMany({
      where: { tenantId, state: "DRAFT", startAt: { gte: dayBoundary(start, timeZone), lt: dayBoundary(plusDays(start, 7), timeZone) } },
      orderBy: { startAt: "asc" },
    });
    check(shifts.length > 0, "There are no drafts to publish for this week.");
    const publishedAt = new Date();
    for (const shift of shifts) {
      const employee = await tx.employee.findFirst({ where: { tenantId, id: shift.employeeId, status: { not: "INACTIVE" } }, select: { id: true } });
      check(employee, "One or more shifts have an inactive employee. Resolve those drafts before publishing.");
      await ensureAvailable(tx, tenantId, shift.employeeId, shift.startAt, shift.endAt, shift.timeZone, shift.id);
      await tx.rosterShift.updateMany({ where: { tenantId, id: shift.id, state: "DRAFT" }, data: { state: "PUBLISHED", publishedAt } });
      await audit(tx, context, "RosterShift", shift.id, "publish", "Roster shift published");
    }
    return `${shifts.length} shift${shifts.length === 1 ? "" : "s"} published.`;
  });
}

export async function cancelShift(slug: string, id: string, _state: FormResult, form: FormData) {
  return runCommand(slug, "roster", async (tx, context) => {
    check(canManage(context, "roster"), "You cannot cancel shifts.");
    const tenantId = context.tenant.id;
    const shift = await tx.rosterShift.findFirst({ where: { tenantId, id, state: { in: blocking } }, select: { id: true, state: true } });
    check(shift, "This shift is unavailable or already cancelled.");
    const reason = bounded(form, "reason", "a cancellation reason", 300, shift.state === "PUBLISHED");
    const changed = await tx.rosterShift.updateMany({ where: { tenantId, id, state: shift.state }, data: { state: "CANCELLED" } });
    check(changed.count === 1, "The shift changed. Reload before continuing.");
    await audit(tx, context, "RosterShift", id, "cancel", reason ? `Roster shift cancelled: ${reason}` : "Draft shift cancelled");
    return "Shift cancelled.";
  });
}
