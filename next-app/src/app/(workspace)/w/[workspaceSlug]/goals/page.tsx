import type { Prisma } from "@prisma/client";
import { ChevronDown, LibraryBig, Plus } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { employeeDate } from "@/lib/presentation";
import { createGoal, createGoalPeriod, saveGoalTemplate } from "@/modules/talent/development-actions";
import { DraftFields, GoalCard, goalCardInclude } from "@/modules/talent/goal-card";
import { goalQuery, readGoalFilters, type GoalFilters } from "@/modules/talent/goal-filters";
import { goalStateNames, isEditableGoal } from "@/modules/talent/goal-lifecycle";
import { goalReviewerIds } from "@/modules/talent/goal-queue";
import { GoalFilterFields } from "@/modules/talent/okr-view";
import styles from "@/modules/talent/okr-view.module.css";
import { peopleFor, talentContext } from "@/modules/talent/server";
import { Button, Empty, Input, Select, Staff, TalentNotice, Textbox, staffName, type TalentSearch } from "@/modules/talent/ui";
import { localDate } from "@/modules/workforce/roster-time";

export const metadata = { title: "Goals & OKRs" };

type GoalsSearch = Promise<Awaited<TalentSearch> & Record<string, string | string[] | undefined>>;
const goalTypes = [{ label: "All types", value: undefined }, { label: "Goals", value: "goals" }, { label: "OKRs", value: "okrs" }] as const;
const pageSize = 25;

export default async function Goals({ params, searchParams }: { params: Promise<{ workspaceSlug: string }>; searchParams: GoalsSearch }) {
  const { workspaceSlug: slug } = await params;
  const raw = await searchParams;
  const filters = readGoalFilters(raw);
  const { workspace, tenantId, manager } = await talentContext(slug, "goals");
  const ownerId = workspace.membership.employeeId;
  const [staff, reviewerIds, periods, settings] = await Promise.all([
    peopleFor(workspace, "goals"), goalReviewerIds(workspace),
    db.talentGoalPeriod.findMany({ where: { tenantId }, orderBy: [{ startsOn: "desc" }, { id: "asc" }] }),
    db.organizationSettings.findUnique({ where: { tenantId }, select: { timeZone: true } }),
  ]);
  const today = localDate(new Date(), settings?.timeZone ?? "UTC");
  const byId = new Map(staff.map((person) => [person.id, person]));
  const hasOwn = Boolean(ownerId && byId.has(ownerId));
  const hasTeam = staff.some(({ id }) => id !== ownerId);
  const approvers = new Set(reviewerIds ?? []);
  const review = Boolean(filters.review);
  if (review && reviewerIds === null) notFound();
  const view = filters.view ?? (filters.employee && filters.employee !== ownerId || !hasOwn ? "team" : "mine");
  if (!review && view === "mine" && !hasOwn) notFound();
  const relevant = review ? staff.filter(({ id }) => approvers.has(id))
    : view === "mine" ? staff.filter(({ id }) => id === ownerId) : staff.filter(({ id }) => id !== ownerId);
  if (raw.employee && (!filters.employee || !relevant.some(({ id }) => id === filters.employee))) notFound();

  const employeeFilter = filters.employee;
  const assignmentStaff = relevant.filter(({ id }) => (!employeeFilter || id === employeeFilter) && (manager || ownerId === id || approvers.has(id)));
  const canCreate = !review && assignmentStaff.length > 0;
  const showCreate = canCreate && raw.panel === "create" && typeof raw.notice !== "string";
  const pagePath = `/w/${slug}/goals`;
  const scope: Prisma.GoalWhereInput = {
    tenantId,
    employeeId: { in: employeeFilter ? [employeeFilter] : relevant.map(({ id }) => id) },
    state: review ? "PENDING" : filters.status,
    isObjective: filters.kind ? filters.kind === "okrs" : undefined,
    periodId: filters.period === "none" ? null : filters.period,
    dueDate: filters.timing ? { lt: new Date(`${today}T00:00:00.000Z`) } : undefined,
    NOT: filters.timing ? { state: "COMPLETE" } : undefined,
    title: filters.search ? { contains: filters.search, mode: "insensitive" } : undefined,
  };
  const [total, templates] = await Promise.all([
    db.goal.count({ where: scope }),
    showCreate ? db.talentGoalTemplate.findMany({ where: { tenantId }, orderBy: { title: "asc" }, take: 100 }) : [],
  ]);
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(filters.page ?? 1, pages);
  const goals = await db.goal.findMany({
    where: scope,
    orderBy: review ? [{ dueDate: "asc" }, { id: "asc" }] : [{ createdAt: "desc" }, { id: "desc" }],
    skip: (page - 1) * pageSize, take: pageSize, include: goalCardInclude,
  });

  const actors = new Set(goals.flatMap((goal) => [
    ...goal.updates.map(({ actorId }) => actorId),
    ...goal.keyResults.flatMap((result) => result.checkIns.map(({ actorId }) => actorId)),
  ]));
  const createOwner = showCreate ? (employeeFilter ?? (view === "mine" ? ownerId : undefined)) : undefined;
  const drafts = goals.filter((goal) => isEditableGoal(goal.state) && (manager || goal.employeeId === ownerId));
  const candidateOwners = [...new Set([...drafts.map((goal) => goal.employeeId), ...(createOwner ? [createOwner] : [])])];
  const candidateManagers = candidateOwners.flatMap((id) => {
    const managerId = byId.get(id)?.managerId;
    return managerId ? [managerId] : [];
  });
  const [parents, actorRecords] = await Promise.all([
    candidateOwners.length ? db.goal.findMany({
      where: {
        tenantId,
        OR: [
          { employeeId: { in: candidateOwners } },
          { employeeId: { in: candidateManagers }, alignable: true, state: "APPROVED" },
        ],
      },
      select: { id: true, title: true, employeeId: true, state: true, alignable: true },
      orderBy: [{ title: "asc" }, { id: "asc" }],
    }) : [],
    actors.size ? db.user.findMany({
      where: { id: { in: [...actors] }, memberships: { some: { tenantId } } }, select: { id: true, name: true },
    }) : [],
  ]);
  const actorNames = new Map(actorRecords.map(({ id, name }) => [id, name]));
  const periodOptions = periods.map(({ id, name }) => ({ value: id, label: name }));

  const visibleParentTitle = (goal: typeof goals[number]) => {
    const parent = goal.parent;
    if (!parent) return undefined;
    if (byId.has(parent.employeeId)) return parent.title;
    if (goal.employeeId === ownerId && parent.alignable && (parent.state === "APPROVED" || parent.state === "COMPLETE")
      && byId.get(goal.employeeId)?.managerId === parent.employeeId) return parent.title;
    return undefined;
  };
  const parentChoices = (employeeId?: string | null, goal?: typeof goals[number]) => {
    const directManager = employeeId ? byId.get(employeeId)?.managerId : undefined;
    const choices = parents.filter((parent) => parent.id !== goal?.id && (
      parent.employeeId === employeeId || parent.employeeId === directManager && parent.alignable && parent.state === "APPROVED"
    )).map((parent) => ({ value: parent.id, label: parent.title }));
    if (goal?.parentId && !choices.some(({ value }) => value === goal.parentId)) {
      choices.unshift({ value: goal.parentId, label: visibleParentTitle(goal) ?? "Existing alignment" });
    }
    return choices;
  };

  const selected: GoalFilters = { ...filters, view, review, page };
  const filterFields = <GoalFilterFields {...selected} />;
  const href = (values: GoalFilters, openCreate = false) => {
    const query = goalQuery(values);
    if (openCreate) query.set("panel", "create");
    return `${query.size ? `${pagePath}?${query}` : pagePath}${openCreate ? "#goal-create" : ""}`;
  };
  const filtered = employeeFilter || filters.kind || filters.search || filters.timing || filters.status && !review || filters.period;

  return (
    <div className="page-stack">
      <header className="page-header">
        <div><h1>Goals &amp; OKRs</h1><p>Set goals, track measurable outcomes, and review the work assigned to you.</p></div>
        {canCreate && !showCreate && <Link className="button button-primary" href={href(selected, true)} prefetch={false}>
          <Plus size={18} aria-hidden="true" /> Create goal or OKR
        </Link>}
      </header>
      <TalentNotice search={searchParams} />
      {showCreate && <section className={`card form-section ${styles.createPanel}`} id="goal-create" tabIndex={-1} aria-labelledby="goal-create-heading">
        <h2 id="goal-create-heading">Create a goal or OKR</h2>
        <form action={createGoal.bind(null, slug)}>
          {filterFields}
          <div className="form-grid">
            <Select name="goal type" label="Type" value={filters.kind === "okrs" ? "OKR" : "GOAL"} values={[{ value: "GOAL", label: "Individual goal" }, { value: "OKR", label: "Objective with key results" }]} />
            <Select name="goal template" label="Goal library template" values={templates.map((template) => ({ value: template.id, label: template.title }))} required={false} placeholder="No template" />
            <Staff staff={assignmentStaff} required placeholder="Select an employee" value={createOwner ?? undefined} />
          </div>
          <DraftFields parents={parentChoices(createOwner)} periods={periodOptions} />
          <div className="form-actions">
            <Button>Create draft</Button>
            <Link className="button button-secondary" href={href(selected)}>Cancel</Link>
          </div>
        </form>
      </section>}
      <section className="card form-section" aria-labelledby="goal-list-heading">
        <nav aria-label="Goal views" className={styles.goalTypes}>
          {hasOwn && <Link href={href({ kind: filters.kind, period: filters.period, view: "mine" })} aria-current={!review && view === "mine" ? "page" : undefined}>My goals</Link>}
          {hasTeam && <Link href={href({ kind: filters.kind, period: filters.period, view: "team" })} aria-current={!review && view === "team" ? "page" : undefined}>Team</Link>}
          {reviewerIds !== null && <Link href={href({ kind: filters.kind, period: filters.period, review: true })}
            aria-current={review ? "page" : undefined}>Needs my review</Link>}
        </nav>
        <div className={styles.listHeading}>
          <h2 id="goal-list-heading">{review ? "Pending approvals" : view === "mine" ? "My goals and OKRs" : "Team goals and OKRs"}</h2>
          <nav aria-label="Goal type" className={styles.goalTypes}>
            {goalTypes.map(({ label, value }) => <Link key={label} href={href({ ...selected, kind: value, page: 1 })}
              aria-current={filters.kind === value ? "page" : undefined}>{label}</Link>)}
          </nav>
        </div>
        <form action={pagePath} method="get" className={styles.employeeFilter} key={goalQuery({ ...selected, page: 1 }).toString()}>
          {filters.kind && <input type="hidden" name="type" value={filters.kind} />}
          {review ? <input type="hidden" name="queue" value="review" /> : <input type="hidden" name="view" value={view} />}
          {relevant.length > 1 && <Staff name="employee" label="Employee" staff={relevant} required={false} placeholder="Everyone in this view" value={employeeFilter} />}
          <Input name="q" label="Search by goal name" required={false} maxLength={80} value={filters.search} />
          {!review && <Select name="status" label="Status" values={Object.entries(goalStateNames).map(([value, label]) => ({ value, label }))} required={false} placeholder="All statuses" value={filters.status} />}
          <Select name="period" label="Planning period" values={[{ value: "none", label: "No planning period" }, ...periodOptions]} required={false} placeholder="All periods" value={filters.period} />
          <Select name="timing" label="Due date" values={[{ value: "overdue", label: "Overdue" }]} required={false} placeholder="Any due date" value={filters.timing} />
          <Button secondary>Apply filters</Button>
          {filtered && <Link className="button button-secondary" href={href({ view, review })}>Clear filters</Link>}
        </form>
        {goals.length === 0 ? <Empty>{filtered ? "No goals or objectives match these filters." : review ? "No goals or objectives need your review." : "There are no goals or objectives in this view."}</Empty>
          : <ul className={styles.goalList}>{goals.map((goal) => {
            const person = byId.get(goal.employeeId);
            const ownerActions = goal.employeeId === ownerId || manager;
            return <GoalCard key={goal.id} slug={slug} goal={goal} employeeName={person ? staffName(person) : "Employee"}
              parentTitle={visibleParentTitle(goal)} parents={ownerActions && isEditableGoal(goal.state) ? parentChoices(goal.employeeId, goal) : []}
              periods={periodOptions} actors={actorNames} filters={selected} ownerActions={ownerActions} review={approvers.has(goal.employeeId)} today={today} timeZone={settings?.timeZone ?? "UTC"} />;
          })}</ul>}
        {pages > 1 && <footer className="table-footer">
          <p>{total} items · Page {page} of {pages}</p>
          <nav aria-label="Goal pages" className="pagination">
            {page > 1 && <Link className="button button-secondary" href={href({ ...selected, page: page - 1 })}>Previous</Link>}
            {page < pages && <Link className="button button-secondary" href={href({ ...selected, page: page + 1 })}>Next</Link>}
          </nav>
        </footer>}
      </section>
      {manager && !review && <>
        <details className={`card ${styles.library}`} open={raw.panel === "periods" || undefined} key={`periods-${raw.panel}-${raw.notice}-${raw.error}`}>
          <summary><span>Manage planning periods</span><ChevronDown size={17} aria-hidden="true" /></summary>
          <form action={createGoalPeriod.bind(null, slug)}>
            {filterFields}
            <div className="form-grid">
              <Input name="period name" label="Period name" maxLength={80} />
              <Input name="period start" label="Start date" type="date" />
              <Input name="period end" label="End date" type="date" />
            </div>
            <div className="form-actions"><Button secondary>Create planning period</Button></div>
            {periods.length > 0 && <ul className="activity-list">{periods.map((period) => <li key={period.id}>
              <strong>{period.name}</strong><small>{employeeDate(period.startsOn)} – {employeeDate(period.endsOn)}</small>
            </li>)}</ul>}
          </form>
        </details>
        <details className={`card ${styles.library}`} open={raw.panel === "library" || undefined} key={`library-${raw.panel}-${raw.notice}-${raw.error}`}>
          <summary><span><LibraryBig size={18} aria-hidden="true" /> Manage goal library</span><ChevronDown size={17} aria-hidden="true" /></summary>
          <form action={saveGoalTemplate.bind(null, slug)}>
            {filterFields}
            <div className="form-grid">
              <Input name="goal name" label="Library goal name" />
              <Input name="weight" label="Default weight (%)" type="number" min={1} max={100} value={100} />
              <Textbox name="details" label="Template details" maxLength={1500} />
            </div>
            <div className="form-actions"><Button secondary>Save library goal</Button></div>
          </form>
        </details>
      </>}
    </div>
  );
}
