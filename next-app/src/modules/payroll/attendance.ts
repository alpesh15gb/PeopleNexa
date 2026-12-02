import "server-only";
import { createHash } from "node:crypto";
import type { ClockEvent, Prisma } from "@prisma/client";
import { isoDate, parseDay, plusDays, weekStart } from "../workforce/calendar";

const minuteMs = 60_000;
const indiaOffsetMs = 330 * minuteMs;

type SourceEmployee = { id: string; startDate: Date | null };
type Punch = Pick<ClockEvent, "id" | "employeeId" | "kind" | "occurredAt">;
type BoundaryPunch = Punch & { boundary: "before" | "after" };

export type PayrollAttendance = {
  workedMinutes: number;
  approvedLeaveMinutes: number;
  issues: string[];
  fingerprint: string;
  hasActivity: boolean;
  /** Where worked time came from: Attendance clock-ins or approved Time Tracking timesheets. */
  source: "clock" | "timesheets";
};

export function payrollMonthBounds(month: string) {
  const firstDay = parseDay(`${month}-01`);
  if (!firstDay) throw new RangeError("Choose a valid payroll month.");
  const nextMonth = new Date(firstDay);
  nextMonth.setUTCMonth(nextMonth.getUTCMonth() + 1);
  return {
    firstDay,
    nextMonth,
    start: new Date(firstDay.getTime() - indiaOffsetMs),
    end: new Date(nextMonth.getTime() - indiaOffsetMs),
  };
}

function groupRows<T>(rows: T[], key: (row: T) => string) {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const value = key(row);
    const group = groups.get(value);
    if (group) group.push(row);
    else groups.set(value, [row]);
  }
  return groups;
}

async function boundaryPunches(tx: Prisma.TransactionClient, tenantId: string, ids: string[], start: Date, end: Date) {
  return tx.$queryRaw<BoundaryPunch[]>`
    SELECT punch.*
    FROM unnest(${ids}::uuid[]) AS staff(id)
    CROSS JOIN LATERAL (
      (SELECT e."id", e."employeeId", e."kind", e."occurredAt", 'before'::text AS boundary
       FROM "ClockEvent" AS e
       WHERE e."tenantId" = ${tenantId}::uuid AND e."employeeId" = staff.id AND e."occurredAt" < ${start}::timestamptz
       ORDER BY e."occurredAt" DESC, e."id" DESC LIMIT 1)
      UNION ALL
      (SELECT e."id", e."employeeId", e."kind", e."occurredAt", 'after'::text AS boundary
       FROM "ClockEvent" AS e
       WHERE e."tenantId" = ${tenantId}::uuid AND e."employeeId" = staff.id AND e."occurredAt" >= ${end}::timestamptz
       ORDER BY e."occurredAt" ASC, e."id" ASC LIMIT 1)
    ) AS punch`;
}

function clockTime(punches: Punch[], boundaries: BoundaryPunch[], from: Date, to: Date) {
  const leading = boundaries.find((event) => event.boundary === "before" && event.kind === "IN");
  const trailing = boundaries.find((event) => event.boundary === "after");
  const usedBoundaries: BoundaryPunch[] = leading ? [leading] : [];
  const weeklyMs = new Map<string, number>();
  const touchedWeeks = new Set<string>();
  const issues = new Set<string>();
  let opened: Date | undefined = leading?.occurredAt;

  function addInterval(inAt: Date, outAt: Date) {
    if (outAt <= inAt) {
      issues.add("A clock-out is at or before its clock-in.");
      return;
    }
    const starts = new Date(Math.max(inAt.getTime(), from.getTime()));
    const ends = Math.min(outAt.getTime(), to.getTime());
    for (let week = weekStart(starts); week.getTime() < ends && starts.getTime() < ends; week = plusDays(week, 7)) {
      const key = isoDate(week);
      const elapsed = Math.min(ends, plusDays(week, 7).getTime()) - Math.max(starts.getTime(), week.getTime());
      touchedWeeks.add(key);
      weeklyMs.set(key, (weeklyMs.get(key) ?? 0) + elapsed);
    }
  }

  for (const event of punches) {
    if (event.occurredAt < from) issues.add("Punches exist before the employee’s start date.");
    touchedWeeks.add(isoDate(weekStart(event.occurredAt)));
    if (event.kind === "IN") {
      if (opened) issues.add("Two clock-ins have no clock-out between them.");
      opened = event.occurredAt;
    } else if (opened) {
      addInterval(opened, event.occurredAt);
      opened = undefined;
    } else {
      issues.add("A clock-out has no matching clock-in.");
    }
  }
  if (opened) {
    if (trailing) usedBoundaries.push(trailing);
    if (trailing?.kind === "OUT") addInterval(opened, trailing.occurredAt);
    else issues.add("A clock-in remains open at the payroll cutoff.");
  }

  return { weeklyMs, touchedWeeks, issues, usedBoundaries };
}

export async function payrollAttendance(
  tx: Prisma.TransactionClient, tenantId: string, month: string, employees: SourceEmployee[],
): Promise<Map<string, PayrollAttendance>> {
  const { start, end, firstDay, nextMonth } = payrollMonthBounds(month);
  if (!employees.length) return new Map();
  const ids = [...new Set(employees.map(({ id }) => id))];
  const employeeScope = { tenantId, employeeId: { in: ids } };
  const weekScope = { ...employeeScope, weekStart: { gte: weekStart(start), lte: weekStart(new Date(end.getTime() - 1)) } };
  const [punches, boundaries, sheets, adjustments, leave, timeEntries] = await Promise.all([
    tx.clockEvent.findMany({
      where: { ...employeeScope, occurredAt: { gte: start, lt: end } },
      orderBy: [{ occurredAt: "asc" }, { id: "asc" }],
      select: { id: true, employeeId: true, kind: true, occurredAt: true },
    }),
    boundaryPunches(tx, tenantId, ids, start, end),
    tx.attendanceSheet.findMany({ where: weekScope, orderBy: { weekStart: "asc" },
      select: { id: true, employeeId: true, weekStart: true, state: true, totalMinutes: true, submittedAt: true, updatedAt: true } }),
    tx.attendanceAdjustment.findMany({ where: weekScope, orderBy: [{ weekStart: "asc" }, { id: "asc" }],
      select: { id: true, employeeId: true, weekStart: true, minutes: true } }),
    tx.leaveSegment.findMany({
      where: { tenantId, date: { gte: firstDay, lt: nextMonth }, state: { in: ["APPROVED", "PENDING"] },
        request: { tenantId, employeeId: { in: ids } } },
      orderBy: [{ date: "asc" }, { id: "asc" }],
      select: { id: true, date: true, minutes: true, state: true, request: { select: { employeeId: true } } },
    }),
    // Timesheet hours (e.g. 9 AM – 6 PM entries) count for people who don't clock in.
    tx.timeEntry.findMany({
      where: { tenantId, date: { gte: firstDay, lt: nextMonth }, timesheet: { tenantId, employeeId: { in: ids } } },
      orderBy: [{ date: "asc" }, { id: "asc" }],
      select: { id: true, date: true, minutes: true, timesheet: { select: { id: true, employeeId: true, weekStart: true, state: true } } },
    }),
  ]);
  const punchesByEmployee = groupRows(punches, (row) => row.employeeId);
  const boundariesByEmployee = groupRows(boundaries, (row) => row.employeeId);
  const sheetsByEmployee = groupRows(sheets, (row) => row.employeeId);
  const adjustmentsByEmployee = groupRows(adjustments, (row) => row.employeeId);
  const leaveByEmployee = groupRows(leave, (row) => row.request.employeeId);
  const timeByEmployee = groupRows(timeEntries, (row) => row.timesheet.employeeId);
  const result = new Map<string, PayrollAttendance>();

  for (const employee of employees) {
    const joined = employee.startDate;
    const from = joined ? new Date(Math.max(start.getTime(), joined.getTime() - indiaOffsetMs)) : start;
    const employeePunches = punchesByEmployee.get(employee.id) ?? [];
    const employeeAdjustments = adjustmentsByEmployee.get(employee.id) ?? [];
    const employeeLeave = leaveByEmployee.get(employee.id) ?? [];
    const { weeklyMs, touchedWeeks, issues, usedBoundaries } = clockTime(employeePunches, boundariesByEmployee.get(employee.id) ?? [], from, end);
    const sheetByWeek = new Map((sheetsByEmployee.get(employee.id) ?? []).map((sheet) => [isoDate(sheet.weekStart), sheet]));
    const adjustmentsByWeek = groupRows(employeeAdjustments, (row) => isoDate(row.weekStart));

    for (const week of adjustmentsByWeek.keys()) touchedWeeks.add(week);
    for (const [week, sheet] of sheetByWeek) {
      if (sheet.weekStart >= from && plusDays(sheet.weekStart, 7) <= end) touchedWeeks.add(week);
    }

    let approvedCorrections = 0;
    const relevantSheets = [];
    for (const week of [...touchedWeeks].sort()) {
      const weekDate = new Date(`${week}T00:00:00.000Z`);
      const weekEnd = plusDays(weekDate, 7);
      const wholeWeek = weekDate >= from && weekEnd <= end;
      const sheet = sheetByWeek.get(week);
      const approved = sheet?.state === "APPROVED" && sheet.submittedAt >= weekEnd;
      const corrections = adjustmentsByWeek.get(week) ?? [];
      const correctionMinutes = corrections.reduce((sum, row) => sum + row.minutes, 0);
      const observedMinutes = Math.floor((weeklyMs.get(week) ?? 0) / minuteMs);
      if (sheet) relevantSheets.push(sheet);
      if (!approved) issues.add(`Attendance for the UTC week of ${week} needs approval.`);
      if (corrections.length && !wholeWeek) issues.add(`The weekly correction for ${week} crosses a payroll or employment boundary.`);
      if (approved && wholeWeek) {
        if (sheet.totalMinutes === observedMinutes + correctionMinutes) approvedCorrections += correctionMinutes;
        else issues.add(`The approved sheet for ${week} differs from its punches and corrections.`);
      }
    }

    const observedMs = [...weeklyMs.values()].reduce((sum, elapsed) => sum + elapsed, 0);
    const clockedMinutes = Math.max(0, Math.floor(observedMs / minuteMs) + approvedCorrections);
    // Clock-ins win when present; otherwise approved timesheets supply the worked time.
    const employeeTime = (timeByEmployee.get(employee.id) ?? []).filter((row) => !joined || row.date >= joined);
    const usesTimesheets = !clockedMinutes && !touchedWeeks.size && employeeTime.length > 0;
    const timesheetMinutes = employeeTime.reduce((sum, row) => row.timesheet.state === "APPROVED" ? sum + row.minutes : sum, 0);
    if (usesTimesheets) {
      const unapproved = [...new Set(employeeTime.filter((row) => row.timesheet.state !== "APPROVED").map((row) => isoDate(row.timesheet.weekStart)))];
      for (const week of unapproved) {
        const label = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${week}T00:00:00Z`));
        issues.add(`The timesheet for the week of ${label} is not approved yet. Approve it in Time Tracking, then refresh attendance.`);
      }
    }
    const workedMinutes = usesTimesheets ? timesheetMinutes : clockedMinutes;
    if (!workedMinutes) issues.add("Confirm zero worked minutes or enter the reviewed time.");
    if (employeeLeave.some((row) => row.state === "PENDING")) issues.add("Leave in this period is still pending approval.");
    if (!joined) issues.add("Start date is missing. Confirm the employee’s payable period.");
    if (joined && employeeLeave.some((row) => row.date < joined)) issues.add("Leave exists before the employee’s start date.");
    const approvedLeaveMinutes = employeeLeave.reduce((total, row) =>
      row.state === "APPROVED" && (!joined || row.date >= joined) ? total + row.minutes : total, 0);
    const fingerprint = createHash("sha256").update(JSON.stringify([
      month, employee.id, employee.startDate, employeePunches, usedBoundaries, relevantSheets, employeeAdjustments, employeeLeave,
      ...(usesTimesheets ? [employeeTime] : []),
    ])).digest("hex");
    const hasActivity = Boolean(employeePunches.length || observedMs || relevantSheets.length || employeeAdjustments.length || employeeLeave.length || employeeTime.length);
    result.set(employee.id, { workedMinutes, approvedLeaveMinutes, issues: [...issues], fingerprint, hasActivity, source: usesTimesheets ? "timesheets" : "clock" });
  }
  return result;
}
