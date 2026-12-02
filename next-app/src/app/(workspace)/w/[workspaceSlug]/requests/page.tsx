import { formatInstant, workspaceTimeZone } from "@/lib/time-zone";
import { ServiceRequestState, type Prisma } from "@prisma/client";
import Link from "next/link";
import { db } from "@/lib/db";
import { canManage, canSubmit, displayInstant, getModule, isUuid, personName, readStaff } from "@/modules/workforce/common";
import { WorkforceForm } from "@/modules/workforce/form";
import { changeRequest, submitServiceRequest } from "@/modules/workforce/request-actions";
import { approvalLabel, approvalStages, hasSupervisorGrant, requestPermissions } from "@/modules/workforce/request-routing";
import { requestQueueScope } from "@/modules/workforce/request-queue";
import { Empty, Field, Status, WorkforceHeader } from "@/modules/workforce/view";

const PAGE_SIZE = 20;

function text(value: string | string[] | undefined, length: number) {
  return typeof value === "string" ? value.trim().slice(0, length) : "";
}

export default async function RequestsPage({ params, searchParams }: {
  params: Promise<{ workspaceSlug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { workspaceSlug: slug } = await params;
  const query = await searchParams;
  const { type } = query;
  const context = await getModule(slug, "requests");
  const manage = canManage(context, "requests");
  const tenantId = context.tenant.id;
  const zone = await workspaceTimeZone(tenantId);
  const staff = await readStaff(context, "requests");
  const staffById = new Map(staff.map((person) => [person.id, person]));
  const path = `/w/${slug}/requests`;
  const review = query.review === "1" && hasSupervisorGrant(context);
  const search = text(query.q, 100);
  const selectedStatus = text(query.status, 15);
  const status = Object.values(ServiceRequestState).find((value) => value === selectedStatus);
  const focus = typeof query.request === "string" && isUuid(query.request) ? query.request : undefined;
  const where: Prisma.ServiceRequestWhereInput = focus ? { AND: [requestQueueScope(context, staff), { id: focus }] } : { AND: [
    requestQueueScope(context, staff, review),
    ...(status ? [{ state: status }] : []),
    ...(search ? [{ OR: [{ subject: { contains: search, mode: "insensitive" as const } }, { type: { name: { contains: search, mode: "insensitive" as const } } }] }] : []),
  ] };
  const [types, total] = await Promise.all([
    db.requestType.findMany({ where: { tenantId, active: true }, orderBy: [{ kind: "asc" }, { name: "asc" }] }),
    db.serviceRequest.count({ where }),
  ]);
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const pageNumber = Number(text(query.page, 9));
  const requestedPage = Number.isSafeInteger(pageNumber) ? Math.max(1, pageNumber) : 1;
  const page = Math.min(pages, requestedPage);
  const previousQueuePage = focus ? requestedPage : page;
  const requests = await db.serviceRequest.findMany({
    where, include: { type: true, events: { orderBy: [{ createdAt: "asc" }, { id: "asc" }], take: 100 } },
    orderBy: [{ updatedAt: "desc" }, { id: "desc" }], take: PAGE_SIZE, skip: (page - 1) * PAGE_SIZE,
  });
  const selectedType = typeof type === "string" && isUuid(type) ? types.find((item) => item.id === type) : undefined;
  const queueHref = (next: { review?: boolean; page?: number; request?: string } = {}) => {
    const params = new URLSearchParams();
    if (next.review ?? review) params.set("review", "1");
    if (search) params.set("q", search);
    if (status) params.set("status", status);
    if (next.page && next.page > 1) params.set("page", String(next.page));
    if (next.request) params.set("request", next.request);
    return params.size ? `${path}?${params}` : path;
  };
  return <div className="page-stack">
    <WorkforceHeader area="Employee services" title="Request Desk" description="Submit general requests and hiring requisitions, then track their review and processing."
      links={manage ? [{ label: "Request types", href: `/w/${slug}/requests/types` }] : []} />
    {canSubmit(context, "requests") && <details open={!!selectedType} className="card form-section request-composer">
      <summary>Submit a request</summary>
      {types.length === 0 ? <p className="muted">Request Desk opens once an administrator configures a request type.</p> :
        selectedType ? <>
          <p><strong>{selectedType.name}</strong> · {approvalLabel(approvalStages(selectedType))} · <Link href={path}>Choose a different type</Link></p>
          {selectedType.instructions && <p className="muted">{selectedType.instructions}</p>}
          <WorkforceForm action={submitServiceRequest.bind(null, slug)} submit="Send request">
            <input type="hidden" name="typeId" value={selectedType.id} />
            <div className="form-grid">
              <Field label="Subject"><input name="subject" maxLength={150} required /></Field>
              <Field label="Details"><textarea name="details" maxLength={4000} rows={4} required /></Field>
            </div>
          </WorkforceForm>
        </> : <form action={path}>
          <Field label="Request type"><select name="type" required defaultValue="">
            <option value="" disabled>Choose a request type</option>
            {types.map((item) => <option key={item.id} value={item.id}>{item.kind === "HIRING" ? "Hiring" : "General"} · {item.name}</option>)}
          </select></Field>
          <div className="form-actions"><button className="button button-primary">Continue</button></div>
        </form>}
    </details>}
    <section className="card" aria-labelledby="request-queue">
      <div className="section-heading"><h2 id="request-queue">{focus ? "Request details" : (review ? "Needs my action" : "Requests")}</h2>
        {focus && <Link className="button button-secondary" href={queueHref({ page: previousQueuePage })}>Back to queue</Link>}
        {!focus && hasSupervisorGrant(context) && <Link className="button button-secondary" href={queueHref({ review: !review })}>{review ? "All requests" : "Needs my action"}</Link>}
      </div>
      {!focus && <form action={path} className="filter-bar">
        {review && <input type="hidden" name="review" value="1" />}
        <label className="field">Search requests<input type="search" name="q" maxLength={100} defaultValue={search} placeholder="Subject or request type" /></label>
        <label className="field">Status<select name="status" defaultValue={status ?? ""}>
          <option value="">All statuses</option>
          {Object.values(ServiceRequestState).map((value) => <option key={value} value={value}>{value[0] + value.slice(1).toLowerCase()}</option>)}
        </select></label>
        <button className="button button-secondary">Apply filters</button>
      </form>}
      {requests.length === 0 ? <Empty>{focus ? "This request is unavailable." : (review ? "No matching requests need your action." : "No requests match these filters.")}</Empty> :
        <div className="table-wrap"><table className="data-table">
          <thead><tr><th scope="col">Request</th><th scope="col">Requester</th><th scope="col">Status</th><th scope="col">History and actions</th></tr></thead>
          <tbody>{requests.map((item) => {
            const person = staffById.get(item.employeeId);
            const permissions = requestPermissions(context, person, item);
            const pendingStage = permissions.stages === 2 && item.state === "PENDING"
              ? item.approvedStages === 0 ? "Awaiting supervisor" : "Awaiting tenant approval"
              : null;
            const approveLabel = permissions.stages !== 2
              ? "Approve"
              : item.approvedStages === 0 ? "Approve (manager step)" : "Approve (HR step)";
            return <tr key={item.id}>
              <td>{focus ? <strong>{item.subject}</strong> : <Link href={queueHref({ request: item.id, page: previousQueuePage })}><strong>{item.subject}</strong></Link>}<br /><small>{item.type.name}</small></td>
              <td>{personName(person)}</td><td><Status state={item.state} />
                {pendingStage && <><br /><small>{pendingStage}</small></>}</td>
              <td><details open={focus === item.id}><summary>{permissions.approve || permissions.complete || permissions.reject ? "Open and decide" : "View request"}</summary>
                <p>{item.details}</p>
                <ul className="activity-list">{item.events.map((event) => <li key={event.id}><span>{event.note}</span><small>{formatInstant(event.createdAt, zone)}</small></li>)}</ul>
                {(permissions.approve || permissions.complete) && <div className="leave-decision">
                  {permissions.approve && <WorkforceForm action={changeRequest.bind(null, slug, item.id, "approve")} submit={approveLabel} compact />}
                  {permissions.complete && <WorkforceForm action={changeRequest.bind(null, slug, item.id, "complete")} submit="Mark as done" compact />}
                </div>}
                {permissions.note && <details className="optional-details"><summary>Add an update for the requester</summary>
                  <WorkforceForm action={changeRequest.bind(null, slug, item.id, "note")} submit="Post update" compact>
                    <Field label="Update"><textarea name="note" maxLength={1000} rows={2} required /></Field>
                  </WorkforceForm></details>}
                {permissions.reject && <details className="optional-details"><summary>Reject request…</summary>
                  <WorkforceForm action={changeRequest.bind(null, slug, item.id, "reject")} submit="Reject request" compact>
                    <Field label="Reason for the requester"><input name="note" maxLength={1000} required /></Field>
                  </WorkforceForm></details>}
                {permissions.withdraw && <WorkforceForm action={changeRequest.bind(null, slug, item.id, "withdraw")} submit="Withdraw my request" compact />}
              </details></td>
            </tr>;
          })}</tbody>
        </table></div>}
      {!focus && total > 0 && <footer className="table-footer">
        <p>{total} {total === 1 ? "request" : "requests"} · Page {page} of {pages}</p>
        {pages > 1 && <nav aria-label="Request pages" className="pagination">
          {page > 1 && <Link className="button button-secondary" href={queueHref({ page: page - 1 })}>Previous</Link>}
          {page < pages && <Link className="button button-secondary" href={queueHref({ page: page + 1 })}>Next</Link>}
        </nav>}
      </footer>}
    </section>
  </div>;
}
