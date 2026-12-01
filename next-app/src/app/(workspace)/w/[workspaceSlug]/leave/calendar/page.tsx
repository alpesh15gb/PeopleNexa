import { db } from "@/lib/db";
import { displayDay, getModule, isoDate, parseDay, personName, readStaff } from "@/modules/workforce/common";
import { Empty, Field, WorkforceHeader } from "@/modules/workforce/view";

export default async function LeaveCalendarPage({ params, searchParams }: {
  params: Promise<{ workspaceSlug: string }>; searchParams: Promise<{ month?: string }>;
}) {
  const { workspaceSlug: slug } = await params;
  const { month } = await searchParams;
  const context = await getModule(slug, "leave");
  const staff = await readStaff(context, "leave");
  const staffById = new Map(staff.map((person) => [person.id, person]));
  const now = new Date();
  const start = typeof month === "string" ? parseDay(`${month}-01`) ?? new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)) : new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const end = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 1));
  const dates = { gte: start, lt: end };
  const [segments, holidays] = await Promise.all([
    db.leaveSegment.findMany({ where: { tenantId: context.tenant.id, date: dates, state: "APPROVED", request: { employeeId: { in: [...staffById.keys()] } } },
      select: { id: true, date: true, minutes: true, request: { select: { employeeId: true } } }, orderBy: { date: "asc" } }),
    db.workforceHoliday.findMany({ where: { tenantId: context.tenant.id, date: dates }, orderBy: { date: "asc" } }),
  ]);
  return <div className="page-stack">
    <WorkforceHeader area="Time off" title="Leave calendar" description="Approved leave and holidays in the selected month." links={[{ label: "Leave requests", href: `/w/${slug}/leave` }]} />
    <section className="card" aria-label="Monthly leave">
      <form className="filter-bar"><Field label="Month"><input type="month" name="month" defaultValue={isoDate(start).slice(0, 7)} required /></Field><button className="button button-secondary">Show month</button></form>
      {segments.length || holidays.length ? <div className="table-wrap"><table className="data-table">
        <thead><tr><th scope="col">Date</th><th scope="col">Scheduled</th></tr></thead>
        <tbody>{[...segments.map((row) => ({ ...row, summary: `${personName(staffById.get(row.request.employeeId))} · ${row.minutes < 480 ? "Half day" : "All day"}` })),
          ...holidays.map((row) => ({ ...row, summary: row.name }))].sort((a, b) => a.date.getTime() - b.date.getTime()).map((item) =>
          <tr key={item.id}><td>{displayDay(item.date)}</td><td>{item.summary}</td></tr>)}</tbody></table></div> :
        <Empty>No approved leave or holidays for this month.</Empty>}
    </section>
  </div>;
}
