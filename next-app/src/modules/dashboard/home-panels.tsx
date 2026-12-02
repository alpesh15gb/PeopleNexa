import "server-only";
import Link from "next/link";
import { can, employeeWhere, type WorkspaceContext } from "@/lib/access";
import { db } from "@/lib/db";
import { workspaceTimeZone } from "@/lib/time-zone";
import { weekStart } from "@/modules/workforce/calendar";
import { currentWorkDate } from "@/modules/workforce/timesheet-entries";

function hours(minutes: number) {
  return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, "0")}m`;
}

/** Personal status cards: clocked in or out, hours logged this week, and pending leave. */
export async function MyWeek({ workspace }: { workspace: WorkspaceContext }) {
  const employeeId = workspace.membership.employeeId;
  if (!employeeId) return null;
  const tenantId = workspace.tenant.id;
  const base = `/w/${workspace.tenant.slug}`;
  const showClock = can(workspace, "attendance", "read");
  const showTime = can(workspace, "time", "read");
  const showLeave = can(workspace, "leave", "read");
  if (!showClock && !showTime && !showLeave) return null;
  const monday = weekStart(currentWorkDate(await workspaceTimeZone(tenantId)));
  const [lastPunch, timesheet, pendingLeave] = await Promise.all([
    showClock ? db.clockEvent.findFirst({ where: { tenantId, employeeId }, orderBy: [{ occurredAt: "desc" }, { id: "desc" }], select: { kind: true } }) : null,
    showTime ? db.timesheet.findFirst({ where: { tenantId, employeeId, weekStart: monday }, include: { entries: { select: { minutes: true } } } }) : null,
    showLeave ? db.leaveRequest.count({ where: { tenantId, employeeId, state: "PENDING" } }) : 0,
  ]);
  const clockedIn = lastPunch?.kind === "IN";
  const weekMinutes = timesheet?.entries.reduce((sum, entry) => sum + entry.minutes, 0) ?? 0;
  const sheetHint = !timesheet ? "Start this week's timesheet →" : timesheet.state === "SUBMITTED" ? "Submitted for review"
    : timesheet.state === "APPROVED" ? "Approved" : timesheet.state === "RETURNED" ? "Returned — needs changes →" : "Add today's hours →";
  return (
    <section className="my-week" aria-label="My week">
      {showClock && <Link className="card my-week-card" href={`${base}/attendance`}>
        <small>Attendance</small>
        <strong>{clockedIn ? "Clocked in" : "Clocked out"}</strong>
        <span>{clockedIn ? "Clock out when you finish →" : "Clock in to start your day →"}</span>
      </Link>}
      {showTime && <Link className="card my-week-card" href={timesheet ? `${base}/time/${timesheet.id}` : `${base}/time`}>
        <small>Hours this week</small>
        <strong>{hours(weekMinutes)}</strong>
        <span>{sheetHint}</span>
      </Link>}
      {showLeave && <Link className="card my-week-card" href={`${base}/leave`}>
        <small>Leave</small>
        <strong>{pendingLeave ? `${pendingLeave} pending` : "Nothing pending"}</strong>
        <span>See your balance or apply →</span>
      </Link>}
    </section>
  );
}

/** Who is away today: approved leave for today plus anyone whose profile is marked "On leave". */
export async function WhosOffToday({ workspace, companyWide }: { workspace: WorkspaceContext; companyWide: boolean }) {
  const tenantId = workspace.tenant.id;
  const base = `/w/${workspace.tenant.slug}`;
  const self = workspace.membership.employeeId;
  const today = currentWorkDate(await workspaceTimeZone(tenantId));
  const leaveToday = await db.leaveSegment.findMany({
    where: { tenantId, date: today, state: "APPROVED" },
    select: { request: { select: { employeeId: true, type: { select: { name: true } } } } }, take: 100,
  });
  const people = await db.employee.findMany({
    where: { AND: [employeeWhere(workspace), { OR: [{ id: { in: leaveToday.map((row) => row.request.employeeId) } }, { status: "ON_LEAVE" }] }] },
    select: { id: true, firstName: true, lastName: true },
    orderBy: [{ firstName: "asc" }, { lastName: "asc" }],
  });
  const reasons = new Map(leaveToday.map((row) => [row.request.employeeId, row.request.type.name]));
  const away = people.filter((person) => person.id !== self);
  return (
    <section className="card dashboard-panel">
      <div className="panel-heading"><div><h2>Who&apos;s off today</h2><p>{companyWide ? "Across the company" : "In your team"}</p></div></div>
      {away.length ? <ul className="activity-list">{away.map((person) => <li key={person.id}>
        <Link href={`${base}/people/${person.id}`}>{person.firstName} {person.lastName}</Link>
        <span className="badge badge-on-leave">{reasons.get(person.id) ?? "On leave"}</span>
      </li>)}</ul> : <p className="muted">Everyone is in today.</p>}
    </section>
  );
}
