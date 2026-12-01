import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { canReview, canSubmit, displayDay, displayMinutes, getModule, isUuid, isoDate, personName, plusDays, readStaff } from "@/modules/workforce/common";
import { WorkforceForm } from "@/modules/workforce/form";
import { addTimeEntry, changeTimesheet, removeTimeEntry } from "@/modules/workforce/time-actions";
import { Empty, Field, Panel, Status, WorkforceHeader } from "@/modules/workforce/view";

export default async function TimesheetPage({ params }: { params: Promise<{ workspaceSlug: string; sheetId: string }> }) {
  const { workspaceSlug: slug, sheetId } = await params;
  const context = await getModule(slug, "time");
  if (!isUuid(sheetId)) notFound();
  const tenantId = context.tenant.id;
  const staff = await readStaff(context, "time");
  const sheet = await db.timesheet.findFirst({
    where: { tenantId, id: sheetId, employeeId: { in: staff.map((person) => person.id) } },
    include: { entries: { include: { project: { select: { name: true } } }, orderBy: { date: "asc" } } },
  });
  if (!sheet) notFound();
  const employee = staff.find((person) => person.id === sheet.employeeId);
  const own = sheet.employeeId === context.membership.employeeId && canSubmit(context, "time");
  const edit = own && (sheet.state === "DRAFT" || sheet.state === "RETURNED");
  const review = canReview(context, "time", employee) && sheet.state === "SUBMITTED";
  const projects = edit ? await db.workProject.findMany({ where: { tenantId, active: true }, orderBy: { name: "asc" } }) : [];
  const end = plusDays(sheet.weekStart, 6);
  const maxDate = new Date() < end ? new Date() : end;
  return <div className="page-stack">
    <WorkforceHeader area="Time Tracking" title={`Timesheet · ${personName(employee)}`} description={`${displayDay(sheet.weekStart)} – ${displayDay(end)}`}
      links={[{ label: "All timesheets", href: `/w/${slug}/time` }]} />
    <Panel title="Submission status">
      <Status state={sheet.state} /> <strong>{displayMinutes(sheet.entries.reduce((sum, entry) => sum + entry.minutes, 0))}</strong>
      {sheet.reviewNote && <p>Review note: {sheet.reviewNote}</p>}
      {edit && sheet.entries.length > 0 && <WorkforceForm action={changeTimesheet.bind(null, slug, sheetId, "SUBMITTED")} submit="Submit for review" />}
      {review && <>
        <WorkforceForm action={changeTimesheet.bind(null, slug, sheetId, "APPROVED")} submit="Approve timesheet" />
        <WorkforceForm action={changeTimesheet.bind(null, slug, sheetId, "RETURNED")} submit="Return for corrections">
          <Field label="Review note"><input name="note" maxLength={1000} required /></Field>
        </WorkforceForm>
      </>}
    </Panel>
    {edit && <Panel title="Add working time">
      <WorkforceForm action={addTimeEntry.bind(null, slug, sheetId)} submit="Save time entry">
        <div className="form-grid">
          <Field label="Date"><input name="date" type="date" min={isoDate(sheet.weekStart)} max={isoDate(maxDate)} required /></Field>
          <Field label="Project"><select name="projectId" defaultValue=""><option value="">Common activity</option>{projects.map((project) =>
            <option key={project.id} value={project.id}>{project.name}</option>)}</select></Field>
          <Field label="Activity"><input name="activity" maxLength={120} required /></Field>
          <Field label="Minutes worked"><input name="minutes" type="number" min="1" max="1440" required /></Field>
          <Field label="Comment"><textarea name="comment" rows={2} maxLength={1000} /></Field>
        </div>
      </WorkforceForm>
    </Panel>}
    <section className="card" aria-labelledby="entries-title">
      <div className="section-heading"><h2 id="entries-title">Daily entries</h2></div>
      {sheet.entries.length ? <div className="table-wrap"><table className="data-table">
        <thead><tr><th scope="col">Date</th><th scope="col">Activity</th><th scope="col">Time</th>{edit && <th scope="col">Action</th>}</tr></thead>
        <tbody>{sheet.entries.map((entry) => <tr key={entry.id}>
          <td>{displayDay(entry.date)}</td><td><strong>{entry.activity}</strong><br /><small>{entry.project?.name ?? "Common activity"}</small>
          {entry.comment && <p>{entry.comment}</p>}</td><td>{displayMinutes(entry.minutes)}</td>
          {edit && <td><WorkforceForm action={removeTimeEntry.bind(null, slug, sheetId, entry.id)} submit="Remove" compact /></td>}
        </tr>)}</tbody>
      </table></div> : <Empty>No working time recorded yet.</Empty>}
    </section>
  </div>;
}
