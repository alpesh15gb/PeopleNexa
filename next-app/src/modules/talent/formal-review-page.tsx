import type { Prisma, TalentReviewEvaluator } from "@prisma/client";
import Link from "next/link";
import { notFound } from "next/navigation";
import { can, type ScopedGrant } from "@/lib/access";
import { db } from "@/lib/db";
import { employeeDate } from "@/lib/presentation";
import { FormalReviewSetup } from "./formal-review-setup";
import { readFormalReviewGoals } from "./formal-review-goals";
import { formalReviewScope, formalReviewWhere, reviewStatus, reviewView } from "./formal-review-queue";
import { canReviewDirectReport, canReviewSelf, reviewerGrants } from "./review-access";
import { acknowledgeFormalReview, decideFormalReview, saveReviewResponse } from "./review-actions";
import { ReviewEvaluationAnswers, ReviewEvaluationForm } from "./review-evaluation";
import { readLines, talentContext, validId } from "./server";
import { Button, Empty, Input, Panel, Select, TalentNotice, TalentPage, TalentStatus, staffName, type TalentSearch } from "./ui";

export type FormalReviewSearch = Promise<Awaited<TalentSearch> & {
  view?: string | string[];
  status?: string | string[];
  cycle?: string | string[];
  q?: string | string[];
  page?: string | string[];
}>;

const pageSize = 15;
const statuses = [
  { label: "Needs action", value: "action" },
  { label: "In progress", value: "open" },
  { label: "Published", value: "published" },
  { label: "Cancelled", value: "cancelled" },
  { label: "All statuses", value: "all" },
];

function evaluationTitle(role: TalentReviewEvaluator) {
  return role === "EMPLOYEE" ? "Employee evaluation" : "Manager evaluation";
}

export async function FormalReviewWorkspace({ slug, searchParams }: { slug: string; searchParams: FormalReviewSearch }) {
  const { workspace, tenantId } = await talentContext(slug, "performance");
  const [scope, search] = await Promise.all([formalReviewScope(workspace), searchParams]);
  const views = [
    ...(scope.canSelf ? [{ key: "my", label: "My reviews" }] as const : []),
    ...(scope.canSeeTeam ? [{ key: "team", label: "Team evaluations" }] as const : []),
    ...(scope.canManage ? [{ key: "manage", label: "Manage reviews" }, { key: "setup", label: "Review setup" }] as const : []),
  ];
  const view = reviewView(search.view) ?? (scope.canManage ? "manage" : scope.canSeeTeam ? "team" : "my");
  if (!views.some(({ key }) => key === view)) notFound();
  const path = `/w/${slug}/performance`;
  const career = can(workspace, "career", "read") ? [{ href: `/w/${slug}/career`, label: "Development plans" }] : undefined;
  const tabs = <nav aria-label="Performance views" className="header-actions">{views.map(({ key, label }) => (
    <Link key={key} className={`button button-${view === key ? "primary" : "secondary"}`}
      href={`${path}?view=${key}`} aria-current={view === key ? "page" : undefined}>{label}</Link>
  ))}</nav>;
  const header = "Complete evaluations, publish results, and follow up on reviews.";
  if (view === "setup") return <TalentPage title="Performance reviews" description={header} links={career}>
    {tabs}<TalentNotice search={searchParams} /><FormalReviewSetup slug={slug} tenantId={tenantId} />
  </TalentPage>;

  const status = reviewStatus(search.status);
  const cycle = typeof search.cycle === "string" && validId(search.cycle) ? search.cycle : "";
  const term = typeof search.q === "string" ? search.q.trim().slice(0, 80) : "";
  const visibility = formalReviewWhere(scope, view, "all");
  const tokens = term.split(/\s+/).filter(Boolean);
  const [cycles, matched] = await Promise.all([
    db.talentReviewCycle.findMany({
      where: { tenantId, kind: "PERFORMANCE", reviews: { some: visibility } },
      select: { id: true, name: true }, orderBy: [{ dueDate: "desc" }, { id: "asc" }],
    }),
    term ? db.employee.findMany({ where: { tenantId, AND: tokens.map((token) => ({
      OR: [{ firstName: { contains: token, mode: "insensitive" } }, { lastName: { contains: token, mode: "insensitive" } },
        { employeeNumber: { contains: token, mode: "insensitive" } }],
    })) }, select: { id: true } }) : [],
  ]);
  const where: Prisma.TalentReviewWhereInput = { AND: [
    formalReviewWhere(scope, view, status),
    ...(cycle ? [{ cycleId: cycle }] : []),
    ...(term ? [{ employeeId: { in: matched.map(({ id }) => id) } }] : []),
  ] };
  const total = await db.talentReview.count({ where });
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const requestedPage = typeof search.page === "string" && /^[1-9]\d{0,8}$/.test(search.page) ? Number(search.page) : 1;
  const page = Math.min(requestedPage, pages);
  const reviews = await db.talentReview.findMany({
    where, orderBy: [{ cycle: { dueDate: "asc" } }, { id: "asc" }], skip: (page - 1) * pageSize, take: pageSize,
    select: {
      id: true, completedAt: true, employeeId: true, managerId: true, questions: true,
      cycle: { select: { state: true, name: true, dueDate: true, periodStart: true, periodEnd: true } },
      responses: { select: { evaluator: true, submittedAt: true, updatedAt: true } },
      formalState: { select: {
        publishedAt: true, acknowledgedAt: true, cancelledAt: true, cancellationReason: view === "manage",
        reassignments: view === "manage" ? {
          orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 1, select: { reason: true, createdAt: true },
        } : false,
      } },
    },
  });
  const approvable = new Set(scope.approvable);
  const evaluators = new Map<string, TalentReviewEvaluator>();
  for (const review of reviews) {
    if (review.cycle.state !== "OPEN" || review.completedAt || review.formalState?.cancelledAt) continue;
    if (scope.canSelf && scope.employeeId === review.employeeId) evaluators.set(review.id, "EMPLOYEE");
    else if (scope.employeeId && scope.employeeId === review.managerId && approvable.has(review.employeeId)) evaluators.set(review.id, "MANAGER");
  }
  const reviewIds = reviews.map(({ id }) => id);
  const personIds = [...new Set(reviews.flatMap(({ employeeId, managerId }) => managerId ? [employeeId, managerId] : [employeeId]))];
  const [responses, people, goalSnapshots] = await Promise.all([
    reviewIds.length ? db.talentReviewResponse.findMany({
      where: { tenantId, reviewId: { in: reviewIds }, OR: [
        ...(scope.employeeId && evaluators.size ? [{ employeeId: scope.employeeId, reviewId: { in: [...evaluators.keys()] } }] : []),
        { submittedAt: { not: null }, review: { formalState: { is: { publishedAt: { not: null } } } } },
        ...(view === "manage" ? [{ submittedAt: { not: null }, review: { completedAt: { not: null } } }] : []),
      ] },
      select: { reviewId: true, evaluator: true, answers: true },
    }) : [],
    personIds.length ? db.employee.findMany({
      where: { tenantId, id: { in: personIds } }, select: { id: true, firstName: true, lastName: true, managerId: true },
    }) : [],
    readFormalReviewGoals(workspace, reviews.filter((review) => !review.formalState?.cancelledAt)),
  ]);
  const peopleById = new Map(people.map((person) => [person.id, person]));
  const responsesByReview = new Map(responses.map((response) => [`${response.reviewId}:${response.evaluator}`, response.answers]));
  const eligibilityIds = [...new Set([...personIds, ...people.flatMap(({ managerId }) => managerId ? [managerId] : [])])];
  const eligible = view === "manage" && eligibilityIds.length
    ? await reviewerGrants(db, tenantId, "performance", eligibilityIds) : new Map<string | null, ScopedGrant[]>();

  const returnFields = <>
    <input type="hidden" name="review view" value={view} />
    <input type="hidden" name="review status" value={status} />
    <input type="hidden" name="review page" value={page} />
    {cycle && <input type="hidden" name="review cycle" value={cycle} />}
    {term && <input type="hidden" name="review staff" value={term} />}
  </>;
  const pageHref = (number: number) => {
    const query = new URLSearchParams({ view, status, page: String(number) });
    if (cycle) query.set("cycle", cycle);
    if (term) query.set("q", term);
    return `${path}?${query}`;
  };
  const today = new Date().toISOString().slice(0, 10);
  const currentView = views.find(({ key }) => key === view)?.label ?? "Reviews";

  return <TalentPage title="Performance reviews" description={header} links={career}>
    {tabs}
    <TalentNotice search={searchParams} />
    <Panel title={currentView}>
      <form action={path} method="get">
        <input type="hidden" name="view" value={view} />
        <div className="form-grid">
          <Select name="status" label="Status" values={statuses} value={status} />
          <Select name="cycle" label="Review cycle" required={false} placeholder="All cycles"
            values={cycles.map(({ id, name }) => ({ value: id, label: name }))} value={cycle} />
          {view !== "my" && <Input name="q" label="Employee name or ID" value={term} maxLength={80} required={false} />}
        </div>
        <div className="form-actions">
          <Button secondary>Apply filters</Button>
          <Link className="button button-secondary" href={`${path}?view=${view}`}>Clear filters</Link>
        </div>
      </form>
    </Panel>
    {!reviews.length && <Panel title="Evaluations"><Empty>{status === "action" ? "Nothing needs your action." : "No reviews match these filters."}</Empty></Panel>}
    {reviews.map((review) => {
      const subject = peopleById.get(review.employeeId);
      const published = review.formalState?.publishedAt;
      const cancelled = review.formalState?.cancelledAt;
      const acknowledged = review.formalState?.acknowledgedAt;
      const statusLabel = cancelled ? "CANCELLED" : acknowledged ? "ACKNOWLEDGED" : published ? "PUBLISHED"
        : review.completedAt ? "Ready to publish" : review.cycle.state === "DRAFT" ? "DRAFT"
        : review.cycle.dueDate.toISOString().slice(0, 10) < today ? "OVERDUE" : "OPEN";
      const evaluator = evaluators.get(review.id);
      const own = review.responses.find((response) => response.evaluator === evaluator);
      const managerSubmitted = review.responses.some((item) => item.evaluator === "MANAGER" && item.submittedAt);
      const employeeSubmitted = review.responses.some((item) => item.evaluator === "EMPLOYEE" && item.submittedAt);
      const questions = readLines(review.questions);
      const currentManager = subject?.managerId;
      const canResolve = view === "manage" && !cancelled && !review.completedAt && !published && review.cycle.state !== "CLOSED";
      const canReassign = canResolve && !managerSubmitted && currentManager && currentManager !== review.employeeId && currentManager !== review.managerId
        && canReviewDirectReport(eligible.get(currentManager) ?? [], "performance");
      const assignedGrants = eligible.get(review.managerId) ?? [];
      const readableGrants = review.managerId === currentManager ? assignedGrants : assignedGrants.filter(({ scope }) => scope === "ALL");
      const managerOutOfScope = review.managerId && !managerSubmitted && !canReviewDirectReport(readableGrants, "performance");
      const employeeOutOfScope = !employeeSubmitted && !canReviewSelf(eligible.get(review.employeeId) ?? [], "performance");
      const supervisor = review.managerId ? peopleById.get(review.managerId) : null;
      const snapshot = goalSnapshots.get(review.id);
      return <Panel key={review.id} title={`${subject ? staffName(subject) : "Employee"} · ${review.cycle.name}`}>
        <div className="header-actions">
          <TalentStatus value={statusLabel} />
          <small>Due {employeeDate(review.cycle.dueDate)}</small>
          {review.cycle.periodStart && review.cycle.periodEnd && <small>{employeeDate(review.cycle.periodStart)} – {employeeDate(review.cycle.periodEnd)}</small>}
        </div>
        <div className="details-grid">
          <div>Employee evaluation<br /><TalentStatus value={employeeSubmitted ? "SUBMITTED" : "PENDING"} /></div>
          {review.managerId && <div>Manager evaluation{supervisor ? ` · ${staffName(supervisor)}` : ""}<br /><TalentStatus value={managerSubmitted ? "SUBMITTED" : "PENDING"} /></div>}
        </div>
        {snapshot && <details>
          <summary>Goals &amp; OKRs at launch</summary>
          {snapshot.length ? <ul className="activity-list">{snapshot.map((goal, index) => (
            <li key={index}>
              <div><strong>{goal.title}</strong><small className="cell-meta">{goal.kind === "OKR" ? "OKR" : "Goal"} · Due {employeeDate(new Date(`${goal.dueDate}T00:00:00Z`))}</small></div>
              <span>{goal.progress}%</span>
            </li>
          ))}</ul> : <p className="muted">There were no eligible goals in the review period.</p>}
        </details>}
        {evaluator && !own?.submittedAt && <ReviewEvaluationForm action={saveReviewResponse.bind(null, slug, "PERFORMANCE", review.id)}
          questions={questions} answers={responsesByReview.get(`${review.id}:${evaluator}`)} revision={own?.updatedAt} fields={returnFields} />}
        {review.completedAt && !published && view !== "manage" && <p className="muted">The evaluations are complete. HR will publish the results.</p>}
        {review.completedAt && !cancelled && (published || view === "manage") && <div className="form-grid">
          {review.responses.filter((response) => response.submittedAt).map((response) => (
            <ReviewEvaluationAnswers key={response.evaluator} title={evaluationTitle(response.evaluator)} questions={questions}
              answers={responsesByReview.get(`${review.id}:${response.evaluator}`) ?? []} />
          ))}
        </div>}
        {view === "manage" && !published && !cancelled && review.completedAt && review.cycle.state === "OPEN" &&
          <form className="form-actions" action={decideFormalReview.bind(null, slug, review.id)}>
            {returnFields}<button className="button button-primary" type="submit" name="review action" value="PUBLISH">Publish review</button>
          </form>}
        {published && !acknowledged && scope.employeeId === review.employeeId && scope.canSelf &&
          <form className="form-actions" action={acknowledgeFormalReview.bind(null, slug, review.id)}>
            {returnFields}<Button>Acknowledge review</Button>
          </form>}
        {canResolve && <details>
          <summary>Resolve review</summary>
          {managerOutOfScope && <p>The assigned manager cannot currently evaluate this employee.</p>}
          {employeeOutOfScope && <p>The employee needs an active login and self-review access.</p>}
          <form action={decideFormalReview.bind(null, slug, review.id)}>
            {returnFields}<Input name="reason" label="Reason for changing the review" maxLength={500} />
            <div className="form-actions">
              {canReassign && <button className="button button-primary" type="submit" name="review action" value="REASSIGN">Assign to current reporting manager</button>}
              <button className="button button-secondary" type="submit" name="review action" value="CANCEL">Cancel incomplete review</button>
            </div>
          </form>
        </details>}
        {view === "manage" && cancelled && review.formalState?.cancellationReason && <p>{review.formalState.cancellationReason}</p>}
        {view === "manage" && review.formalState?.reassignments?.map((change) => (
          <p key={change.createdAt.toISOString()} className="muted">Last reassigned {employeeDate(change.createdAt)} · {change.reason}</p>
        ))}
      </Panel>;
    })}
    {total > 0 && <footer className="table-footer">
      <p>{total} {total === 1 ? "review" : "reviews"} · Page {page} of {pages}</p>
      {pages > 1 && <nav aria-label="Review pages" className="pagination">
        {page > 1 && <Link className="button button-secondary" href={pageHref(page - 1)}>Previous</Link>}
        {page < pages && <Link className="button button-secondary" href={pageHref(page + 1)}>Next</Link>}
      </nav>}
    </footer>}
  </TalentPage>;
}
