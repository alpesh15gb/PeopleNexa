import Link from "next/link";
import type { WorkspaceContext } from "@/lib/access";
import { db } from "@/lib/db";
import { displayDay, displayMinutes, personName } from "./common";
import { WorkforceForm } from "./form";
import { decideQueuedLeave } from "./leave-actions";
import { pendingLeaveReview, reviewItem, reviewPage, reviewPageSize, reviewQueueHref, workforceReviewStaff, type ReviewSearch } from "./review-queue";
import { ReviewQueueFooter } from "./review-queue-view";
import { Empty, Field, Panel, Status, WorkforceHeader } from "./view";

function dates(start: Date, end: Date) {
  return start.getTime() === end.getTime() ? displayDay(start) : `${displayDay(start)} – ${displayDay(end)}`;
}

function dayDuration(minutes: number) {
  if (minutes === 480) return "Full day";
  if (minutes === 240) return "Half day";
  return displayMinutes(minutes);
}

export async function LeaveReviewQueue({ context, query }: { context: WorkspaceContext; query: ReviewSearch }) {
  const { slug, id: tenantId } = context.tenant;
  const path = `/w/${slug}/leave`;
  const staff = await workforceReviewStaff(context, "leave");
  const staffById = new Map(staff.map((person) => [person.id, person]));
  const where = pendingLeaveReview(tenantId, staff);
  const total = staff.length ? await db.leaveRequest.count({ where }) : 0;
  const page = Math.min(reviewPage(query.page), Math.max(1, Math.ceil(total / reviewPageSize)));
  const inboxLink = { label: "Back to Inbox", href: `/w/${slug}/inbox` };
  const id = reviewItem(query.item);

  if (query.item !== undefined) {
    const request = id && total ? await db.leaveRequest.findFirst({
      where: { ...where, id },
      include: { type: { select: { name: true } }, segments: { orderBy: { date: "asc" } } },
    }) : null;
    const partialDecision = request?.segments.some((segment) => segment.state !== "PENDING");
    return <div className="page-stack">
      <WorkforceHeader area="Time off" title="Review leave request" description="Check the dates and the employee’s request before deciding."
        links={[{ label: "Back to leave queue", href: reviewQueueHref(path, page) }, inboxLink]} />
      {request ? <Panel title={personName(staffById.get(request.employeeId))}>
        <p><strong>{request.type.name}</strong> · {dates(request.startDate, request.endDate)}</p>
        {request.comment && <p>{request.comment}</p>}
        <ul className="activity-list">{request.segments.map((segment) => <li key={segment.id}>
          <span>{displayDay(segment.date)} · {dayDuration(segment.minutes)}</span><Status state={segment.state} />
        </li>)}</ul>
        <WorkforceForm action={decideQueuedLeave.bind(null, slug, request.id, "APPROVED", page)}
          submit={partialDecision ? "Approve pending dates" : "Approve request"} />
        <details>
          <summary>{partialDecision ? "Reject pending dates" : "Reject request"}</summary>
          <WorkforceForm action={decideQueuedLeave.bind(null, slug, request.id, "REJECTED", page)} submit="Confirm rejection" compact>
            <Field label="Decision note (optional)"><textarea name="decision" rows={2} maxLength={1000} /></Field>
          </WorkforceForm>
        </details>
      </Panel> : <Panel title="Request unavailable"><Empty>This leave request is no longer in your review queue.</Empty></Panel>}
    </div>;
  }

  const requests = total ? await db.leaveRequest.findMany({
    where, include: { type: { select: { name: true } } }, orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    skip: (page - 1) * reviewPageSize, take: reviewPageSize,
  }) : [];
  const notice = query.notice === "approved" ? "Leave request approved." : query.notice === "rejected" ? "Leave request rejected." : null;
  return <div className="page-stack">
    <WorkforceHeader area="Time off" title="Leave requests to review" description="Open a request to check its dates and record a decision."
      links={[inboxLink, { label: "Leave requests and balances", href: path }]} />
    {notice && <p className="module-success" role="status">{notice}</p>}
    <section className="card" aria-label="Pending leave requests">
      {requests.length ? <>
        <div className="table-wrap"><table className="data-table">
          <thead><tr><th scope="col">Employee</th><th scope="col">Leave type</th><th scope="col">Dates</th><th scope="col">Action</th></tr></thead>
          <tbody>{requests.map((request) => {
            const name = personName(staffById.get(request.employeeId));
            return <tr key={request.id}>
              <th scope="row">{name}</th><td>{request.type.name}</td><td>{dates(request.startDate, request.endDate)}</td>
              <td><Link href={reviewQueueHref(path, page, request.id)} aria-label={`Review request for ${name}, ${dates(request.startDate, request.endDate)}`}>Review request</Link></td>
            </tr>;
          })}</tbody>
        </table></div>
        <ReviewQueueFooter path={path} page={page} total={total} />
      </> : <Empty>No leave requests need your review.</Empty>}
    </section>
  </div>;
}
