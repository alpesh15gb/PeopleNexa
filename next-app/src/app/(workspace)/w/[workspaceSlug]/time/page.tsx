import Link from "next/link";
import { db } from "@/lib/db";
import {
  canManage, canSubmit, displayMinutes, getModule, isoDate, personName, readStaff, weekChoices, weekRangeLabel, weekStart,
} from "@/modules/workforce/common";
import { WorkforceForm } from "@/modules/workforce/form";
import { createTimesheet } from "@/modules/workforce/time-actions";
import { Empty, Field, Panel, Status, WeekSelect, WorkforceHeader } from "@/modules/workforce/view";

export default async function TimeTrackingPage({ params }: { params: Promise<{ workspaceSlug: string }> }) {
  const { workspaceSlug: slug } = await params;
  const context = await getModule(slug, "time");
  const staff = await readStaff(context, "time");
  const byId = new Map(staff.map((person) => [person.id, person]));
  const self = context.membership.employeeId;
  const submit = canSubmit(context, "time");
  const sheets = await db.timesheet.findMany({
    where: { tenantId: context.tenant.id, employeeId: { in: [...byId.keys()] } },
    include: { entries: { select: { minutes: true } } }, orderBy: [{ weekStart: "desc" }, { updatedAt: "desc" }], take: 100,
  });
  const thisWeek = weekStart(new Date());
  const current = submit ? sheets.find((sheet) => sheet.employeeId === self && isoDate(sheet.weekStart) === isoDate(thisWeek)) : undefined;
  const mine = sheets.filter((sheet) => sheet.employeeId === self);
  const others = sheets.filter((sheet) => sheet.employeeId !== self);
  const toReview = others.filter((sheet) => sheet.state === "SUBMITTED").length;
  const hours = (sheet: (typeof sheets)[number]) => displayMinutes(sheet.entries.reduce((sum, row) => sum + row.minutes, 0));

  return <div className="page-stack">
    <WorkforceHeader area="Workforce" title="Time Tracking" description="Record the hours you work each day (for example 9 AM – 6 PM), then submit each week for review."
      links={canManage(context, "time") ? [{ label: "Manage projects", href: `/w/${slug}/time/projects` }] : []} />

    {submit && <Panel title="This week">
      {current ? <div className="this-week">
        <p><strong>{weekRangeLabel(current.weekStart)}</strong> · {hours(current)} recorded · <Status state={current.state} /></p>
        <Link className="button button-primary" href={`/w/${slug}/time/${current.id}`}>
          {current.state === "DRAFT" || current.state === "RETURNED" ? "Add today's hours" : "View this week"}
        </Link>
      </div> : <WorkforceForm action={createTimesheet.bind(null, slug)} submit="Start timesheet">
        <input type="hidden" name="weekStart" value={isoDate(thisWeek)} />
        <p className="muted">You haven&apos;t started a timesheet for {weekRangeLabel(thisWeek)} yet.</p>
      </WorkforceForm>}
      <details className="optional-details"><summary>Fill in an earlier week</summary>
        <WorkforceForm action={createTimesheet.bind(null, slug)} submit="Open week">
          <Field label="Week"><WeekSelect choices={weekChoices(thisWeek, 9).slice(1)} /></Field>
        </WorkforceForm>
      </details>
    </Panel>}

    {submit && <section className="card" aria-labelledby="my-sheets">
      <div className="section-heading"><h2 id="my-sheets">My timesheets</h2></div>
      {mine.length ? <SheetTable slug={slug} rows={mine.map((sheet) => ({ ...sheet, hours: hours(sheet), name: "" }))} showName={false} /> :
        <Empty>No timesheets yet. Start this week&apos;s timesheet above.</Empty>}
    </section>}

    {(others.length > 0 || !submit) && <section className="card" aria-labelledby="team-sheets">
      <div className="section-heading"><h2 id="team-sheets">Team timesheets{toReview ? ` · ${toReview} waiting for your review` : ""}</h2></div>
      {others.length ? <SheetTable slug={slug} showName
        rows={[...others].sort((a, b) => Number(b.state === "SUBMITTED") - Number(a.state === "SUBMITTED"))
          .map((sheet) => ({ ...sheet, hours: hours(sheet), name: personName(byId.get(sheet.employeeId)) }))} /> :
        <Empty>No timesheets from your team yet.</Empty>}
    </section>}
  </div>;
}

function SheetTable({ slug, rows, showName }: {
  slug: string; showName: boolean;
  rows: { id: string; weekStart: Date; state: string; hours: string; name: string }[];
}) {
  return <div className="table-wrap"><table className="data-table">
    <thead><tr>{showName && <th scope="col">Employee</th>}<th scope="col">Week</th><th scope="col">Hours</th><th scope="col">Status</th><th scope="col"><span className="sr-only">Open</span></th></tr></thead>
    <tbody>{rows.map((sheet) => <tr key={sheet.id}>
      {showName && <td>{sheet.name}</td>}
      <td>{weekRangeLabel(sheet.weekStart)}</td><td>{sheet.hours}</td><td><Status state={sheet.state} /></td>
      <td><Link href={`/w/${slug}/time/${sheet.id}`}>{showName && sheet.state === "SUBMITTED" ? "Review" : "Open"}</Link></td>
    </tr>)}</tbody>
  </table></div>;
}
