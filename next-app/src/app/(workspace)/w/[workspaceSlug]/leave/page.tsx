import { db } from "@/lib/db";
import { canManage, canReview, canSubmit, displayDay, getModule, personName, readStaff } from "@/modules/workforce/common";
import { WorkforceForm } from "@/modules/workforce/form";
import { decideLeave, submitLeave } from "@/modules/workforce/leave-actions";
import { LeaveReviewQueue } from "@/modules/workforce/leave-review";
import { reviewQueueHref, type ReviewSearch } from "@/modules/workforce/review-queue";
import { Empty, Field, Panel, StaffSelect, Status, WorkforceHeader } from "@/modules/workforce/view";

function days(minutes: number) {
  return `${minutes / 480} day${minutes === 480 ? "" : "s"}`;
}

export default async function LeavePage({ params, searchParams }: {
  params: Promise<{ workspaceSlug: string }>;
  searchParams: Promise<ReviewSearch>;
}) {
  const { workspaceSlug: slug } = await params;
  const context = await getModule(slug, "leave");
  const query = await searchParams;
  if (query.queue === "review") return <LeaveReviewQueue context={context} query={query} />;
  const tenantId = context.tenant.id;
  const self = context.membership.employeeId;
  const manage = canManage(context, "leave");
  const year = new Date().getUTCFullYear();
  const staff = await readStaff(context, "leave");
  const staffById = new Map(staff.map((person) => [person.id, person]));
  const [types, requests, entitlements, used] = await Promise.all([
    db.leaveType.findMany({ where: { tenantId, active: true }, orderBy: { name: "asc" } }),
    db.leaveRequest.findMany({
      where: { tenantId, employeeId: { in: staff.map((person) => person.id) } },
      include: { type: { select: { name: true } }, segments: { orderBy: { date: "asc" } } },
      orderBy: { createdAt: "desc" }, take: 80,
    }),
    self ? db.leaveEntitlement.findMany({ where: { tenantId, employeeId: self, year } }) : [],
    self ? db.leaveSegment.findMany({
      where: { tenantId, date: { gte: new Date(Date.UTC(year, 0, 1)), lt: new Date(Date.UTC(year + 1, 0, 1)) },
        state: { in: ["PENDING", "APPROVED"] }, request: { employeeId: self } },
      select: { state: true, minutes: true, request: { select: { typeId: true } } },
    }) : [],
  ]);
  const base = `/w/${slug}/leave`;
  const otherStaff = staff.filter((person) => person.id !== self);
  const canApply = canSubmit(context, "leave");
  const reviewsTeam = staff.some((person) => canReview(context, "leave", person));
  const typeField = <Field label="Leave type"><select name="typeId" required defaultValue=""><option value="" disabled>Choose a leave type</option>
    {types.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></Field>;
  const dates = <><Field label="First day"><input type="date" name="startDate" required /></Field>
    <Field label="Last day"><input type="date" name="endDate" required /></Field>
    <Field label="Duration"><select name="duration"><option value="FULL">Full working days</option><option value="HALF">Half day</option></select></Field>
    <Field label="Comment"><textarea name="comment" rows={2} maxLength={1000} /></Field></>;
  return (
    <div className="page-stack">
      <WorkforceHeader area="Time off" title="Leave requests"
        description={reviewsTeam ? "Apply for time off, track your balance, and review team requests." : "Apply for time off and check your requests and balance."}
        links={[...(reviewsTeam ? [{ label: "Needs my review", href: reviewQueueHref(base) }] : []),
          { label: "Leave calendar", href: `${base}/calendar` }, { label: "Balance history", href: `${base}/history` },
          ...(manage ? [{ label: "Leave policies", href: `${base}/policies` }] : [])]} />
      {self && types.length > 0 && (
        <section className="card" aria-label="Leave balance">
          <div className="section-heading"><div><h2>My leave balance</h2><p>{year} working days, including pending reservations</p></div></div>
          <div className="table-wrap"><table className="data-table">
            <thead><tr><th scope="col">Type</th><th scope="col">Allowance</th><th scope="col">Pending</th><th scope="col">Approved</th><th scope="col">Available</th></tr></thead>
            <tbody>{types.map((item) => {
              const allowance = entitlements.find((entry) => entry.typeId === item.id)?.annualMinutes ?? item.annualMinutes;
              const pending = used.filter((entry) => entry.request.typeId === item.id && entry.state === "PENDING").reduce((sum, entry) => sum + entry.minutes, 0);
              const approved = used.filter((entry) => entry.request.typeId === item.id && entry.state === "APPROVED").reduce((sum, entry) => sum + entry.minutes, 0);
              return <tr key={item.id}><th scope="row">{item.name}</th><td>{days(allowance)}</td><td>{days(pending)}</td><td>{days(approved)}</td><td>{days(allowance - pending - approved)}</td></tr>;
            })}</tbody>
          </table></div>
        </section>
      )}
      {canApply && (
        <Panel title="Apply for leave">{types.length ? (
          <WorkforceForm action={submitLeave.bind(null, slug)} submit="Submit leave request"><div className="form-grid">{typeField}{dates}</div></WorkforceForm>
        ) : <p className="muted">Leave requests open once an administrator configures a leave type.</p>}</Panel>
      )}
      {manage && types.length > 0 && otherStaff.length > 0 && (
        <Panel title="Assign approved leave">
          <details><summary>Book leave for an employee</summary>
            <WorkforceForm action={submitLeave.bind(null, slug)} submit="Assign leave">
              <div className="form-grid"><Field label="Employee"><StaffSelect staff={otherStaff} /></Field>{typeField}{dates}</div>
            </WorkforceForm>
          </details>
        </Panel>
      )}
      <section className="card" aria-labelledby="leave-list">
        <div className="section-heading"><h2 id="leave-list">Request history</h2></div>
        {requests.length === 0 ? <Empty>No leave requests in your scope.</Empty> : (
          <div className="table-wrap"><table className="data-table">
            <thead><tr><th scope="col">Employee and type</th><th scope="col">Dates</th><th scope="col">Status</th><th scope="col">Actions</th></tr></thead>
            <tbody>{requests.map((request) => {
              const employee = staffById.get(request.employeeId);
              const review = canReview(context, "leave", employee);
              const mixed = request.state === "APPROVED" && request.segments.some((segment) => segment.state === "REJECTED");
              const cancellable = (self === request.employeeId || review) && ["PENDING", "APPROVED"].includes(request.state);
              return <tr key={request.id}>
                <td><strong>{personName(employee)}</strong><br /><small>{request.type.name}</small></td>
                <td>{displayDay(request.startDate)}{request.endDate.getTime() !== request.startDate.getTime() ? ` – ${displayDay(request.endDate)}` : ""}<br />
                  <small>{days(request.segments.reduce((sum, segment) => sum + segment.minutes, 0))} requested</small></td>
                <td><Status state={mixed ? "MIXED" : request.state} /></td>
                <td><details><summary>View details</summary>
                  {request.comment && <p>{request.comment}</p>}{request.decision && <p>Decision note: {request.decision}</p>}
                  {request.segments.length > 0 && <ul className="activity-list">{request.segments.map((segment) => (
                    <li key={segment.id}><span>{displayDay(segment.date)} · {days(segment.minutes)}</span><Status state={segment.state} />
                      {review && segment.state === "PENDING" && request.segments.length > 1 && <>
                        <WorkforceForm action={decideLeave.bind(null, slug, request.id, "APPROVED", segment.id)} submit="Approve day" compact />
                        <WorkforceForm action={decideLeave.bind(null, slug, request.id, "REJECTED", segment.id)} submit="Reject day" compact />
                      </>}
                    </li>
                  ))}</ul>}
                  {review && request.state === "PENDING" && <>
                    <WorkforceForm action={decideLeave.bind(null, slug, request.id, "APPROVED", null)} submit="Approve pending dates" compact />
                    <WorkforceForm action={decideLeave.bind(null, slug, request.id, "REJECTED", null)} submit="Reject pending dates" compact>
                      <Field label="Decision note"><input name="decision" maxLength={1000} /></Field>
                    </WorkforceForm>
                  </>}
                  {cancellable && <WorkforceForm action={decideLeave.bind(null, slug, request.id, "CANCELLED", null)} submit="Cancel request" compact />}
                </details></td>
              </tr>;
            })}</tbody>
          </table></div>
        )}
      </section>
    </div>
  );
}
