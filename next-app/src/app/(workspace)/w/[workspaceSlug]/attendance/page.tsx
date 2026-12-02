import { db } from "@/lib/db";
import { formatInstant, workspaceTimeZone } from "@/lib/time-zone";
import {
  canReview, canSubmit, displayDay, displayInstant, displayMinutes, getModule, isoDate, personName, plusDays, readStaff, weekChoices, weekRangeLabel, weekStart,
} from "@/modules/workforce/common";
import { adjustAttendance, punch, reviewAttendance, submitAttendance } from "@/modules/workforce/attendance-actions";
import { AttendanceReviewQueue } from "@/modules/workforce/attendance-review";
import { WorkforceForm } from "@/modules/workforce/form";
import { reviewQueueHref, type ReviewSearch } from "@/modules/workforce/review-queue";
import { Empty, Field, Panel, Status, WeekSelect, WorkforceHeader } from "@/modules/workforce/view";

export default async function AttendancePage({ params, searchParams }: {
  params: Promise<{ workspaceSlug: string }>;
  searchParams: Promise<ReviewSearch>;
}) {
  const { workspaceSlug: slug } = await params;
  const context = await getModule(slug, "attendance");
  const query = await searchParams;
  if (query.queue === "review") return <AttendanceReviewQueue context={context} query={query} />;
  const tenantId = context.tenant.id;
  const zone = await workspaceTimeZone(tenantId);
  const self = context.membership.employeeId;
  const staff = await readStaff(context, "attendance");
  const staffById = new Map(staff.map((person) => [person.id, person]));
  const canClock = canSubmit(context, "attendance");
  const reviewsTeam = staff.some((person) => canReview(context, "attendance", person));
  const [events, sheets, adjustments] = await Promise.all([
    self && canClock ? db.clockEvent.findMany({ where: { tenantId, employeeId: self },
      orderBy: [{ occurredAt: "desc" }, { id: "desc" }], take: 20 }) : [],
    db.attendanceSheet.findMany({ where: { tenantId, employeeId: { in: [...staffById.keys()] } },
      orderBy: [{ weekStart: "desc" }, { submittedAt: "desc" }], take: 100 }),
    db.attendanceAdjustment.findMany({ where: { tenantId, employeeId: { in: [...staffById.keys()] } },
      orderBy: { createdAt: "desc" }, take: 150 }),
  ]);
  const inProgress = events[0]?.kind === "IN";
  const latestClosedWeek = plusDays(weekStart(new Date()), -7);
  const path = `/w/${slug}/attendance`;
  return <div className="page-stack">
    <WorkforceHeader area="Workforce" title="Clock & attendance"
      description={canClock ? "Clock in or out, track your punches, and submit a week for review." : "See weekly hours and review team attendance."}
      links={[...(reviewsTeam ? [{ label: "Needs my review", href: reviewQueueHref(path) }] : []),
        { label: "Historical attendance", href: `${path}/history` }]} />
    {canClock && <>
      <Panel title={inProgress ? "Clocked in" : "Clocked out"}>
        {events[0] && <p className="muted">Last punch {formatInstant(events[0].occurredAt, zone)}</p>}
        <WorkforceForm action={punch.bind(null, slug, inProgress ? "OUT" : "IN")} submit={inProgress ? "Clock out" : "Clock in"}>
          <Field label="Note (optional)"><input name="note" maxLength={1000} /></Field>
        </WorkforceForm>
      </Panel>
      <Panel title="Submit an attendance period">
        <p className="muted">You can submit a week once it has ended (weeks run Monday to Sunday, UTC). Make sure you clocked out on your last day. After you submit, the week is locked unless a reviewer sends it back.</p>
        <WorkforceForm action={submitAttendance.bind(null, slug)} submit="Submit attendance">
          <Field label="Week"><WeekSelect choices={weekChoices(latestClosedWeek, 8)} /></Field>
        </WorkforceForm>
      </Panel>
    </>}
    <section className="card" aria-labelledby="attendance-sheets">
      <div className="section-heading"><h2 id="attendance-sheets">Attendance sheets</h2></div>
      {sheets.length ? <div className="table-wrap"><table className="data-table">
        <thead><tr><th scope="col">Employee</th><th scope="col">Week</th><th scope="col">Recorded time</th><th scope="col">Status</th><th scope="col">Details</th></tr></thead>
        <tbody>{sheets.map((sheet) => {
          const review = canReview(context, "attendance", staffById.get(sheet.employeeId));
          const corrections = adjustments.filter((item) => item.employeeId === sheet.employeeId && isoDate(item.weekStart) === isoDate(sheet.weekStart));
          const earlySubmission = sheet.submittedAt < plusDays(sheet.weekStart, 7);
          const version = sheet.updatedAt.toISOString();
          return <tr key={sheet.id}>
            <td>{personName(staffById.get(sheet.employeeId))}</td><td>{weekRangeLabel(sheet.weekStart)}</td>
            <td>{displayMinutes(sheet.totalMinutes)}</td><td><Status state={sheet.state} /></td>
            <td><details><summary>View sheet</summary>
              {earlySubmission && sheet.state !== "RETURNED" && <p>This sheet was submitted before the week ended. A reviewer can return or reopen it so the employee can submit a new sheet.</p>}
              {sheet.reviewNote && <p>Review note: {sheet.reviewNote}</p>}
              {corrections.length > 0 && <ul className="activity-list">{corrections.map((item) => <li key={item.id}>
                <span>{item.minutes > 0 ? "+" : "−"}{displayMinutes(Math.abs(item.minutes))} · {item.reason}</span><small>{formatInstant(item.createdAt, zone)}</small></li>)}</ul>}
              {review && sheet.state === "SUBMITTED" && <>
                {!earlySubmission && sheet.weekStart <= latestClosedWeek && <WorkforceForm action={reviewAttendance.bind(null, slug, sheet.id, "approve", version)} submit="Approve attendance" compact />}
                <WorkforceForm action={reviewAttendance.bind(null, slug, sheet.id, "return", version)} submit="Return for corrections" compact>
                  <Field label="Reason"><input name="note" maxLength={1000} required /></Field>
                </WorkforceForm>
              </>}
              {review && sheet.state === "APPROVED" && <WorkforceForm action={reviewAttendance.bind(null, slug, sheet.id, "reopen", version)} submit="Reopen approved sheet" compact>
                <Field label="Reason"><input name="note" maxLength={1000} required /></Field>
              </WorkforceForm>}
              {review && sheet.state === "RETURNED" && <WorkforceForm action={adjustAttendance.bind(null, slug, sheet.id)} submit="Record adjustment" compact>
                <div className="time-grid">
                  <Field label="Correction"><select name="direction" defaultValue="add"><option value="add">Add time</option><option value="remove">Remove time</option></select></Field>
                  <Field label="Hours"><input type="number" name="hours" min="0" max="24" defaultValue={0} required /></Field>
                  <Field label="Minutes"><select name="extraMinutes" defaultValue={0}>{[0, 5, 10, 15, 20, 30, 45].map((value) => <option key={value} value={value}>{value}</option>)}</select></Field>
                </div>
                <Field label="Reason"><input name="note" maxLength={1000} required /></Field>
              </WorkforceForm>}
              {!corrections.length && !sheet.reviewNote && !review && <p>No review notes or adjustments.</p>}
            </details></td>
          </tr>;
        })}</tbody>
      </table></div> : <Empty>No attendance sheets in your scope.</Empty>}
    </section>
    {canClock && <Panel title="Recent punches">
      {events.length ? <ul className="activity-list">{events.map((entry) => <li key={entry.id}>
        <strong>{entry.kind === "IN" ? "In" : "Out"}</strong><span>{entry.note}</span><small>{formatInstant(entry.occurredAt, zone)}</small>
      </li>)}</ul> : <Empty>No punches recorded yet.</Empty>}
    </Panel>}
  </div>;
}
