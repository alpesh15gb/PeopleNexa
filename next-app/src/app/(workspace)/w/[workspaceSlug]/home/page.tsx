import type { Metadata } from "next";
import Link from "next/link";
import { Building2, CalendarDays, UserCheck, UserRoundPlus, UsersRound } from "lucide-react";
import { can, employeeWhere, hasTenantGrant } from "@/lib/access";
import { requireWorkspace } from "@/lib/auth";
import { db } from "@/lib/db";
import { employeeDate, employeeStatus, initials } from "@/lib/presentation";
import { workspaceInbox } from "@/modules/inbox";
import { weekStart } from "@/modules/workforce/calendar";

function hours(minutes: number) {
  return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, "0")}m`;
}

export const metadata: Metadata = { title: "Dashboard" };

const monthFormat = new Intl.DateTimeFormat("en-US", { month: "short", timeZone: "UTC" });
const numberFormat = new Intl.NumberFormat("en-US");

function lastSixMonths(today: Date) {
  return Array.from({ length: 6 }, (_, index) => {
    const date = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + index - 5, 1));
    return { date, key: date.toISOString().slice(0, 7), label: monthFormat.format(date) };
  });
}

export default async function Dashboard({ params }: { params: Promise<{ workspaceSlug: string }> }) {
  const { workspaceSlug } = await params;
  const workspace = await requireWorkspace(workspaceSlug);
  const base = `/w/${workspace.tenant.slug}`;
  const scope = employeeWhere(workspace);
  const today = new Date();
  const months = lastSixMonths(today);
  const [statuses, departments, starts, recentPeople, inbox] = await Promise.all([
    db.employee.groupBy({ where: scope, by: ["status"], _count: { _all: true } }),
    db.employee.groupBy({ where: scope, by: ["department"], _count: { _all: true } }),
    db.employee.findMany({
      where: { AND: [scope, { startDate: { gte: months[0].date, lte: today } }] },
      select: { startDate: true },
    }),
    db.employee.findMany({
      where: scope,
      take: 5,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      select: { id: true, firstName: true, lastName: true, jobTitle: true, department: true, status: true, startDate: true },
    }),
    workspaceInbox(workspace),
  ]);
  const employeeId = workspace.membership.employeeId;
  const monday = weekStart(today);
  const todayDate = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()));
  const tenantId = workspace.tenant.id;
  const [lastPunch, timesheet, pendingLeave, offToday] = await Promise.all([
    employeeId && can(workspace, "attendance", "read")
      ? db.clockEvent.findFirst({ where: { tenantId, employeeId }, orderBy: [{ occurredAt: "desc" }, { id: "desc" }] }) : null,
    employeeId && can(workspace, "time", "read")
      ? db.timesheet.findFirst({ where: { tenantId, employeeId, weekStart: monday }, include: { entries: { select: { minutes: true } } } }) : null,
    employeeId && can(workspace, "leave", "read")
      ? db.leaveRequest.count({ where: { tenantId, employeeId, state: "PENDING" } }) : 0,
    db.leaveSegment.findMany({
      where: { tenantId, date: todayDate, state: "APPROVED", request: { employeeId: { not: employeeId ?? undefined } } },
      select: { request: { select: { employeeId: true, type: { select: { name: true } } } } }, take: 50,
    }),
  ]);
  // Count both approved leave for today and people whose profile is marked "On leave" (e.g. long-term absence).
  const visibleOff = await db.employee.findMany({
    where: { AND: [scope, { OR: [{ id: { in: offToday.map((row) => row.request.employeeId) } }, { status: "ON_LEAVE" }] }] },
    select: { id: true, firstName: true, lastName: true, status: true },
    orderBy: [{ firstName: "asc" }, { lastName: "asc" }],
  });
  const leaveTypeFor = new Map(offToday.map((row) => [row.request.employeeId, row.request.type.name]));
  const away = visibleOff.filter((person) => person.id !== employeeId).map((person) => ({
    id: person.id, name: `${person.firstName} ${person.lastName}`, reason: leaveTypeFor.get(person.id) ?? "On leave",
  }));
  const weekMinutes = timesheet?.entries.reduce((sum, entry) => sum + entry.minutes, 0) ?? 0;
  const clockedIn = lastPunch?.kind === "IN";
  const companyWide = hasTenantGrant(workspace, "employee", "read");
  const total = statuses.reduce((count, row) => count + row._count._all, 0);
  const metrics = [
    { label: companyWide ? "Total people" : "People in my team", count: total, icon: UsersRound, tone: "teal" },
    { label: "Active employees", count: statuses.find((row) => row.status === "ACTIVE")?._count._all ?? 0, icon: UserCheck, tone: "blue" },
    { label: "On leave", count: statuses.find((row) => row.status === "ON_LEAVE")?._count._all ?? 0, icon: CalendarDays, tone: "amber" },
    { label: "Departments", count: departments.length, icon: Building2, tone: "purple" },
  ];
  const startCounts = new Map<string, number>();
  for (const row of starts) {
    const key = row.startDate.toISOString().slice(0, 7);
    startCounts.set(key, (startCounts.get(key) ?? 0) + 1);
  }
  const chart = months.map((month) => ({ ...month, count: startCounts.get(month.key) ?? 0 }));
  const chartMax = Math.max(1, ...chart.map((month) => month.count));
  const teams = departments.toSorted((a, b) => b._count._all - a._count._all || a.department.localeCompare(b.department));
  const canRead = can(workspace, "employee", "read");
  const canAdd = hasTenantGrant(workspace, "employee", "write");
  const quickLinks = [
    ...(employeeId && can(workspace, "time", "read") ? [{ title: "Log my hours", href: `${base}/time` }] : []),
    ...(employeeId && can(workspace, "leave", "read") ? [{ title: "Apply for leave", href: `${base}/leave` }] : []),
    { title: "Inbox", href: `${base}/inbox` },
    ...(canRead && total > 1 ? [{ title: "Employee directory", href: `${base}/people` }] : []),
    ...(canRead && workspace.membership.employeeId ? [{ title: "My profile", href: `${base}/me` }] : []),
    ...(can(workspace, "goals", "read") ? [{ title: "Goals & OKRs", href: `${base}/goals` }] : []),
    ...(hasTenantGrant(workspace, "role", "manage") ? [{ title: "Manage roles", href: `${base}/admin/roles` }] : []),
    ...(hasTenantGrant(workspace, "audit", "read") ? [{ title: "Audit log", href: `${base}/admin/audit` }] : []),
  ];

  return (
    <div className="page-stack dashboard">
      <header className="page-header dashboard-header">
        <div>
          <p className="eyebrow">{workspace.tenant.name}</p>
          <h1>Welcome back, {workspace.user.name.trim().split(/\s+/)[0]}</h1>
          <p>{new Intl.DateTimeFormat("en", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).format(today)}</p>
        </div>
        {canAdd && (
          <div className="header-actions">
            <Link className="button button-primary" href={`${base}/people/new`}>
              <UserRoundPlus size={18} aria-hidden /> Add employee
            </Link>
          </div>
        )}
      </header>

      {quickLinks.length > 0 && (
        <section className="card quick-access" aria-labelledby="quick-access-heading">
          <h2 id="quick-access-heading">Quick access</h2>
          {quickLinks.map(({ title, href }) => <Link key={href} className="button button-secondary" href={href}>{title}</Link>)}
        </section>
      )}

      {employeeId && (lastPunch !== null || timesheet !== null || can(workspace, "time", "read") || can(workspace, "leave", "read")) && (
        <section className="my-week" aria-label="My week">
          {can(workspace, "attendance", "read") && <Link className="card my-week-card" href={`${base}/attendance`}>
            <small>Attendance</small>
            <strong>{clockedIn ? "Clocked in" : "Clocked out"}</strong>
            <span>{clockedIn ? "Clock out when you finish →" : "Clock in to start your day →"}</span>
          </Link>}
          {can(workspace, "time", "read") && <Link className="card my-week-card" href={timesheet ? `${base}/time/${timesheet.id}` : `${base}/time`}>
            <small>Hours this week</small>
            <strong>{hours(weekMinutes)}</strong>
            <span>{!timesheet ? "Start this week's timesheet →" : timesheet.state === "SUBMITTED" ? "Submitted for review" :
              timesheet.state === "APPROVED" ? "Approved" : timesheet.state === "RETURNED" ? "Returned — needs changes →" : "Add today's hours →"}</span>
          </Link>}
          {can(workspace, "leave", "read") && <Link className="card my-week-card" href={`${base}/leave`}>
            <small>Leave</small>
            <strong>{pendingLeave ? `${pendingLeave} pending` : "Nothing pending"}</strong>
            <span>See your balance or apply →</span>
          </Link>}
        </section>
      )}

      {(inbox.length > 0 || can(workspace, "leave", "approve") || can(workspace, "time", "approve")) && <section className="card dashboard-panel">
        <div className="panel-heading"><div><h2>Needs your attention</h2><p>Approvals and tasks waiting on you</p></div><Link className="button button-secondary" href={`${base}/inbox`}>Open inbox</Link></div>
        {inbox.length ? <ul className="activity-list">{inbox.map((item) => <li key={item.href}><Link href={item.href}>{item.label}</Link><span className="badge badge-on-leave">{item.count}</span></li>)}</ul>
          : <p className="muted">You&apos;re all caught up. Nothing is waiting for your approval.</p>}
      </section>}

      {total > 1 && <section className="card dashboard-panel">
        <div className="panel-heading"><div><h2>Who&apos;s off today</h2><p>{companyWide ? "Across the company" : "In your team"}</p></div></div>
        {away.length ? <ul className="activity-list">{away.map((person) => <li key={person.id}>
          <Link href={`${base}/people/${person.id}`}>{person.name}</Link><span className="badge badge-on-leave">{person.reason}</span>
        </li>)}</ul> : <p className="muted">Everyone is in today.</p>}
      </section>}

      {total > 1 && <h2 className="dashboard-section-title">{companyWide ? "Company overview" : "My team"}</h2>}
      {total > 1 && <>
      <section className="metric-grid" aria-label="Workforce metrics">
        {metrics.map(({ label, count, icon: Icon, tone }) => (
          <article className="card metric-card" key={label}>
            <span className={`metric-icon metric-${tone}`}><Icon size={21} strokeWidth={1.8} aria-hidden /></span>
            <p>{label}</p>
            <strong>{numberFormat.format(count)}</strong>
          </article>
        ))}
      </section>

      <div className="dashboard-charts">
        <section className="card dashboard-panel">
          <div className="panel-heading">
            <div><h2>New hires</h2><p>Employee start dates over the last 6 months</p></div>
            <span className="panel-total">{numberFormat.format(starts.length)} total</span>
          </div>
          <ol className="hire-chart" aria-label="New hires by month">
            {chart.map(({ key, label, count }, index) => (
              <li key={key} className={index === chart.length - 1 ? "chart-current" : undefined}>
                <span className="chart-count">{count}</span>
                <div className="chart-track" aria-hidden>
                  <span style={{ height: count ? `${(count / chartMax) * 100}%` : "3px" }} />
                </div>
                <span className="chart-label">{label}</span>
              </li>
            ))}
          </ol>
        </section>

        <section className="card dashboard-panel">
          <div className="panel-heading"><div><h2>Departments</h2><p>Headcount by team</p></div></div>
          {teams.length ? (
            <ul className="team-chart">
              {teams.map(({ department, _count }) => (
                <li key={department}>
                  <div><span>{department}</span><strong>{_count._all}</strong></div>
                  <div className="team-track" aria-hidden><span style={{ width: `${(_count._all / total) * 100}%` }} /></div>
                </li>
              ))}
            </ul>
          ) : <p className="panel-empty">No departments in your scope yet.</p>}
        </section>
      </div>

      <section className="card dashboard-panel recent-panel">
        <div className="panel-heading">
          <div><h2>Recently added</h2><p>Latest employee records</p></div>
          {canRead && <Link href={`${base}/people`} className="button button-secondary">Open directory</Link>}
        </div>
        {recentPeople.length ? (
          <div className="table-wrap">
            <table className="data-table">
              <thead><tr><th scope="col">Employee</th><th scope="col">Department</th><th scope="col">Start date</th><th scope="col">Status</th></tr></thead>
              <tbody>
                {recentPeople.map((person) => {
                  const name = `${person.firstName} ${person.lastName}`;
                  return (
                    <tr key={person.id}>
                      <td>
                        <Link className="person-cell" href={`${base}/people/${person.id}`}>
                          <span className="avatar" aria-hidden>{initials(name)}</span>
                          <span><strong>{name}</strong><small>{person.jobTitle}</small></span>
                        </Link>
                      </td>
                      <td>{person.department}</td>
                      <td>{employeeDate(person.startDate)}</td>
                      <td><span className={`badge badge-${person.status.toLowerCase()}`}>{employeeStatus(person.status)}</span></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : <p className="panel-empty">No employee records are visible in this workspace.</p>}
      </section>
      </>}
    </div>
  );
}
