import Link from "next/link";
import type { WorkspaceContext } from "@/lib/access";
import { db } from "@/lib/db";
import { formatInstant, workspaceTimeZone } from "@/lib/time-zone";
import { decideQueuedAttendance } from "./attendance-actions";
import { displayDay, displayInstant, displayMinutes, personName, plusDays } from "./common";
import { WorkforceForm } from "./form";
import { pendingAttendanceReview, reviewItem, reviewPage, reviewPageSize, reviewQueueHref, workforceReviewStaff, type ReviewSearch } from "./review-queue";
import { ReviewQueueFooter } from "./review-queue-view";
import { Empty, Field, Panel, WorkforceHeader } from "./view";

function weekRange(start: Date) {
  return `${displayDay(start)} – ${displayDay(plusDays(start, 6))}`;
}

export async function AttendanceReviewQueue({ context, query }: { context: WorkspaceContext; query: ReviewSearch }) {
  const { slug, id: tenantId } = context.tenant;
  const zone = await workspaceTimeZone(tenantId);
  const path = `/w/${slug}/attendance`;
  const staff = await workforceReviewStaff(context, "attendance");
  const staffById = new Map(staff.map((person) => [person.id, person]));
  const where = pendingAttendanceReview(tenantId, staff);
  const total = staff.length ? await db.attendanceSheet.count({ where }) : 0;
  const page = Math.min(reviewPage(query.page), Math.max(1, Math.ceil(total / reviewPageSize)));
  const inboxLink = { label: "Back to Inbox", href: `/w/${slug}/inbox` };
  const id = reviewItem(query.item);

  if (query.item !== undefined) {
    const sheet = id && total ? await db.attendanceSheet.findFirst({ where: { ...where, id } }) : null;
    const corrections = sheet ? await db.attendanceAdjustment.findMany({
      where: { tenantId, employeeId: sheet.employeeId, weekStart: sheet.weekStart },
      orderBy: { createdAt: "desc" },
    }) : [];
    const weekEnd = sheet ? plusDays(sheet.weekStart, 7) : null;
    const canApprove = sheet && weekEnd && sheet.submittedAt >= weekEnd && weekEnd <= new Date();
    const version = sheet?.updatedAt.toISOString();
    return <div className="page-stack">
      <WorkforceHeader area="Workforce" title="Review attendance sheet" description="Check the weekly total and any adjustments before deciding."
        links={[{ label: "Back to attendance queue", href: reviewQueueHref(path, page) }, inboxLink]} />
      {sheet && version ? <Panel title={personName(staffById.get(sheet.employeeId))}>
        <p>{weekRange(sheet.weekStart)} · <strong>{displayMinutes(sheet.totalMinutes)}</strong> recorded</p>
        <p className="muted">Submitted {formatInstant(sheet.submittedAt, zone)}</p>
        {corrections.length > 0 && <>
          <h3>Adjustments</h3>
          <ul className="activity-list">{corrections.map((correction) => <li key={correction.id}>
            <span>{correction.minutes > 0 ? "+" : ""}{correction.minutes} min · {correction.reason}</span>
            <small>{formatInstant(correction.createdAt, zone)}</small>
          </li>)}</ul>
        </>}
        {canApprove ? <WorkforceForm action={decideQueuedAttendance.bind(null, slug, sheet.id, "approve", version, page)} submit="Approve attendance" />
          : <p>This sheet was submitted before the week closed. Return it so the employee can submit a new sheet.</p>}
        <details open={!canApprove}>
          <summary>Return for corrections</summary>
          <WorkforceForm action={decideQueuedAttendance.bind(null, slug, sheet.id, "return", version, page)} submit="Send back" compact>
            <Field label="Reason"><textarea name="note" rows={2} maxLength={1000} required /></Field>
          </WorkforceForm>
        </details>
      </Panel> : <Panel title="Sheet unavailable"><Empty>This attendance sheet is no longer in your review queue.</Empty></Panel>}
    </div>;
  }

  const sheets = total ? await db.attendanceSheet.findMany({
    where, orderBy: [{ submittedAt: "asc" }, { id: "asc" }], skip: (page - 1) * reviewPageSize, take: reviewPageSize,
  }) : [];
  const notice = query.notice === "approved" ? "Attendance sheet approved." : query.notice === "returned" ? "Attendance sheet returned." : null;
  return <div className="page-stack">
    <WorkforceHeader area="Workforce" title="Attendance sheets to review" description="Open a sheet to approve the week or send it back for corrections."
      links={[inboxLink, { label: "Clock & attendance", href: path }]} />
    {notice && <p className="module-success" role="status">{notice}</p>}
    <section className="card" aria-label="Submitted attendance sheets">
      {sheets.length ? <>
        <div className="table-wrap"><table className="data-table">
          <thead><tr><th scope="col">Employee</th><th scope="col">Week</th><th scope="col">Recorded time</th><th scope="col">Action</th></tr></thead>
          <tbody>{sheets.map((sheet) => {
            const name = personName(staffById.get(sheet.employeeId));
            return <tr key={sheet.id}>
              <th scope="row">{name}</th><td>{weekRange(sheet.weekStart)}</td><td>{displayMinutes(sheet.totalMinutes)}</td>
              <td><Link href={reviewQueueHref(path, page, sheet.id)} aria-label={`Review sheet for ${name}, ${weekRange(sheet.weekStart)}`}>Review sheet</Link></td>
            </tr>;
          })}</tbody>
        </table></div>
        <ReviewQueueFooter path={path} page={page} total={total} />
      </> : <Empty>No attendance sheets need your review.</Empty>}
    </section>
  </div>;
}
