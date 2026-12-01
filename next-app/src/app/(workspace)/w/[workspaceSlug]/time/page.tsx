import Link from "next/link";
import { db } from "@/lib/db";
import { canManage, canSubmit, displayDay, displayMinutes, getModule, isoDate, personName, readStaff, weekStart } from "@/modules/workforce/common";
import { WorkforceForm } from "@/modules/workforce/form";
import { createTimesheet } from "@/modules/workforce/time-actions";
import { Empty, Field, Panel, Status, WorkforceHeader } from "@/modules/workforce/view";

export default async function TimeTrackingPage({ params }: { params: Promise<{ workspaceSlug: string }> }) {
  const { workspaceSlug: slug } = await params;
  const context = await getModule(slug, "time");
  const staff = await readStaff(context, "time");
  const byId = new Map(staff.map((person) => [person.id, person]));
  const sheets = await db.timesheet.findMany({
    where: { tenantId: context.tenant.id, employeeId: { in: [...byId.keys()] } },
    include: { entries: { select: { minutes: true } } }, orderBy: [{ weekStart: "desc" }, { updatedAt: "desc" }], take: 100,
  });
  return <div className="page-stack">
    <WorkforceHeader area="Workforce" title="Time Tracking" description="Record activity by week, submit your hours, and review sheets within your reporting scope."
      links={canManage(context, "time") ? [{ label: "Projects", href: `/w/${slug}/time/projects` }] : []} />
    {canSubmit(context, "time") && <Panel title="Start a weekly timesheet">
      <WorkforceForm action={createTimesheet.bind(null, slug)} submit="Create timesheet">
        <Field label="Week starting Monday"><input name="weekStart" type="date" defaultValue={isoDate(weekStart(new Date()))}
          max={isoDate(new Date())} required /></Field>
      </WorkforceForm>
    </Panel>}
    <section className="card" aria-labelledby="time-sheets">
      <div className="section-heading"><h2 id="time-sheets">Timesheets</h2></div>
      {sheets.length ? <div className="table-wrap"><table className="data-table">
        <thead><tr><th scope="col">Employee</th><th scope="col">Week starting</th><th scope="col">Recorded time</th><th scope="col">Status</th></tr></thead>
        <tbody>{sheets.map((sheet) => <tr key={sheet.id}>
          <td><Link href={`/w/${slug}/time/${sheet.id}`}>{personName(byId.get(sheet.employeeId))}</Link></td>
          <td>{displayDay(sheet.weekStart)}</td><td>{displayMinutes(sheet.entries.reduce((sum, row) => sum + row.minutes, 0))}</td>
          <td><Status state={sheet.state} /></td>
        </tr>)}</tbody>
      </table></div> : <Empty>No timesheets in your scope.</Empty>}
    </section>
  </div>;
}
