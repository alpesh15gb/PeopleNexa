import type { Prisma } from "@prisma/client";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { ModuleQuery } from "@/components/module-ui";
import { hasTenantGrant } from "@/lib/access";
import { requireWorkspace } from "@/lib/auth";
import { db } from "@/lib/db";
import { formatInstant, workspaceTimeZone } from "@/lib/time-zone";
import { parseDay, plusDays } from "@/modules/workforce/calendar";

export const metadata: Metadata = { title: "Audit log" };

const auditDate = new Intl.DateTimeFormat("en-US", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "UTC",
});
const pageSize = 50;

export default async function Audit({ params, searchParams }: { params: Promise<{ workspaceSlug: string }>; searchParams: ModuleQuery }) {
  const [{ workspaceSlug }, query] = await Promise.all([params, searchParams]);
  const workspace = await requireWorkspace(workspaceSlug);
  const zone = await workspaceTimeZone(workspace.tenant.id);
  if (!hasTenantGrant(workspace, "audit", "read")) notFound();

  const value = (name: string, limit: number) => typeof query[name] === "string" ? query[name].trim().slice(0, limit) : "";
  const actor = value("actor", 120);
  const change = value("event", 120);
  const fromText = value("from", 10);
  const toText = value("to", 10);
  const from = fromText ? parseDay(fromText) : null;
  const to = toText ? parseDay(toText) : null;
  const invalidRange = Boolean((fromText && !from) || (toText && !to) || (from && to && to < from));
  const activeFilter = actor || change || fromText || toText;
  const where: Prisma.AuditEventWhereInput = {
    tenantId: workspace.tenant.id,
    ...(actor ? { actor: { name: { contains: actor, mode: "insensitive" } } } : {}),
    ...(change ? { OR: [
      { action: { contains: change, mode: "insensitive" } },
      { entityType: { contains: change, mode: "insensitive" } },
      { summary: { contains: change, mode: "insensitive" } },
    ] } : {}),
    createdAt: { gte: from ?? undefined, lt: to ? plusDays(to, 1) : undefined },
  };
  const total = invalidRange ? 0 : await db.auditEvent.count({ where });
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const requestedPage = value("page", 9);
  const page = /^\d{1,8}$/.test(requestedPage) ? Math.max(1, Math.min(Number(requestedPage), pages)) : 1;
  const events = total ? await db.auditEvent.findMany({
    where,
    select: { id: true, action: true, entityType: true, summary: true, createdAt: true, actor: { select: { name: true } } },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    skip: (page - 1) * pageSize, take: pageSize,
  }) : [];
  const path = `/w/${workspace.tenant.slug}/admin/audit`;
  const pageHref = (number: number) => {
    const filters = new URLSearchParams();
    if (actor) filters.set("actor", actor);
    if (change) filters.set("event", change);
    if (fromText) filters.set("from", fromText);
    if (toText) filters.set("to", toText);
    if (number > 1) filters.set("page", String(number));
    return path + (filters.size ? `?${filters}` : "");
  };

  return (
    <div className="page-stack">
      <header className="page-header">
        <div><p className="eyebrow">Administration</p><h1>Audit log</h1><p>Find changes by actor, event or date. Dates and times use UTC.</p></div>
      </header>
      <form action={path} className="card filter-bar">
        <label className="field">Actor<input name="actor" type="search" maxLength={120} defaultValue={actor} /></label>
        <label className="field">Event<input name="event" type="search" maxLength={120} defaultValue={change} /></label>
        <label className="field">From date<input name="from" type="date" defaultValue={fromText} /></label>
        <label className="field">Through date<input name="to" type="date" defaultValue={toText} /></label>
        <div className="header-actions">
          <button type="submit" className="button button-primary">Apply filters</button>
          {activeFilter && <Link href={path}>Clear filters</Link>}
        </div>
      </form>
      {invalidRange && <p className="form-error" role="alert">Choose a valid date range with the start on or before the end.</p>}
      <section className="card" aria-label="Audit events">
        {events.length ? (
          <div className="table-wrap">
            <table className="data-table">
              <thead><tr><th scope="col">Change</th><th scope="col">Actor</th><th scope="col">Date and time</th></tr></thead>
              <tbody>
                {events.map((event) => (
                  <tr key={event.id}>
                    <td><strong>{event.summary}</strong><br /><small>{auditArea(event.entityType)}</small></td>
                    <td>{event.actor?.name ?? "System"}</td>
                    <td><time dateTime={event.createdAt.toISOString()}>{formatInstant(event.createdAt, zone)}</time></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : !invalidRange && <p className="panel-empty">{activeFilter ? "No changes match these filters." : "Your workspace has no recorded changes yet."}</p>}
        {total > 0 && <nav className="table-footer" aria-label="Audit log pages">
          <p>{total} {total === 1 ? "event" : "events"} · Page {page} of {pages}</p>
          <div className="header-actions">
            {page > 1 && <Link className="button button-secondary" href={pageHref(page - 1)}>Previous</Link>}
            {page < pages && <Link className="button button-secondary" href={pageHref(page + 1)}>Next</Link>}
          </div>
        </nav>}
      </section>
    </div>
  );
}

const areas: Record<string, string> = {
  Timesheet: "Time Tracking", WorkProject: "Time Tracking", RosterShift: "Roster", AttendanceSheet: "Attendance", ClockEvent: "Attendance",
  LeaveRequest: "Leave", LeaveType: "Leave", employee: "People", Employee: "People", Membership: "Access", Invitation: "Invitations",
};

function auditArea(entityType: string) {
  return areas[entityType] ?? entityType.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/^./, (letter) => letter.toUpperCase());
}
