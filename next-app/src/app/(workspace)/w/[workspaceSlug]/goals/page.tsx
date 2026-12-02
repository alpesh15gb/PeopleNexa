import { formatInstant, workspaceTimeZone } from "@/lib/time-zone";
import { ChevronDown, LibraryBig, Plus } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { can } from "@/lib/access";
import { db } from "@/lib/db";
import { employeeDate } from "@/lib/presentation";
import { createGoal, saveGoalTemplate, updateGoal } from "@/modules/talent/development-actions";
import { GoalFilterFields, GoalProgress, KeyResults } from "@/modules/talent/okr-view";
import styles from "@/modules/talent/okr-view.module.css";
import { peopleFor, talentContext, validId } from "@/modules/talent/server";
import { Button, Empty, Input, Select, Staff, TalentNotice, TalentStatus, Textbox, staffName, utcTime, type TalentSearch } from "@/modules/talent/ui";

export const metadata = { title: "Goals & OKRs" };

type GoalsSearch = Promise<Awaited<TalentSearch> & { employee?: string | string[]; type?: string | string[]; panel?: string | string[] }>;
const filters = [{ label: "All", value: "" }, { label: "Goals", value: "goals" }, { label: "OKRs", value: "okrs" }] as const;

export default async function Goals({ params, searchParams }: { params: Promise<{ workspaceSlug: string }>; searchParams: GoalsSearch }) {
  const { workspaceSlug: slug } = await params;
  const { employee, type, panel, error, notice } = await searchParams;
  const { workspace, tenantId, manager } = await talentContext(slug, "goals");
  const ownerId = workspace.membership.employeeId;
  const zone = await workspaceTimeZone(tenantId);
  const [staff, approvable] = await Promise.all([
    peopleFor(workspace, "goals"),
    can(workspace, "goals", "approve") ? peopleFor(workspace, "goals", "approve") : [],
  ]);
  const people = new Map(staff.map((employee) => [employee.id, staffName(employee)]));
  if (employee && (typeof employee !== "string" || !validId(employee) || !people.has(employee))) notFound();
  const employeeFilter = typeof employee === "string" && employee ? employee : undefined;
  const kind = type === "goals" || type === "okrs" ? type : undefined;
  const approvers = new Set(approvable.map((employee) => employee.id));
  const goalStaff = manager ? staff : [...new Map([...approvable, ...staff.filter((employee) => employee.id === ownerId)].map((employee) => [employee.id, employee])).values()];
  const assignmentStaff = employeeFilter ? goalStaff.filter((person) => person.id === employeeFilter) : goalStaff;
  const canCreate = assignmentStaff.length > 0;
  const showCreate = canCreate && panel === "create" && typeof notice !== "string";
  const libraryError = panel === "library" && typeof error === "string";
  const pagePath = `/w/${slug}/goals`;
  const scope = { tenantId, employeeId: { in: employeeFilter ? [employeeFilter] : [...people.keys()] } };
  const [goals, templates, parents] = await Promise.all([db.goal.findMany({
    where: { ...scope, ...(kind && { isObjective: kind === "okrs" }) },
    orderBy: [{ dueDate: "asc" }, { id: "asc" }], take: 100,
    include: {
      parent: { select: { title: true } },
      updates: { orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 10 },
      keyResults: {
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        include: { checkIns: { select: { id: true, createdAt: true, previousValue: true, currentValue: true, note: true }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 10 } },
      },
    },
  }), showCreate ? db.talentGoalTemplate.findMany({ where: { tenantId }, orderBy: { title: "asc" }, take: 100 }) : [],
  showCreate ? db.goal.findMany({
    where: { tenantId, employeeId: { in: assignmentStaff.filter((person) => people.has(person.id)).map((person) => person.id) } },
    select: { id: true, title: true, employeeId: true }, orderBy: [{ title: "asc" }, { id: "asc" }], take: 100,
  }) : []]);
  const filterFields = <GoalFilterFields employee={employeeFilter} kind={kind} />;

  const filterHref = (value: string, openCreate = false) => {
    const query = new URLSearchParams();
    if (employeeFilter) query.set("employee", employeeFilter);
    if (value) query.set("type", value);
    if (openCreate) query.set("panel", "create");
    const href = query.size ? `${pagePath}?${query}` : pagePath;
    return openCreate ? `${href}#goal-create` : href;
  };

  return (
    <div className="page-stack">
      <header className="page-header">
        <div>
          <h1>Goals &amp; OKRs</h1>
          <p>Set individual goals or track objectives against measurable key results.</p>
        </div>
        {canCreate && !showCreate && (
          <Link className="button button-primary" href={filterHref(kind ?? "", true)} prefetch={false}>
            <Plus size={18} aria-hidden="true" /> Create goal or OKR
          </Link>
        )}
      </header>
      <TalentNotice search={searchParams} />
      {showCreate && <section className={`card form-section ${styles.createPanel}`} id="goal-create" tabIndex={-1} aria-labelledby="goal-create-heading">
        <h2 id="goal-create-heading">Create a goal or OKR</h2>
        <form action={createGoal.bind(null, slug)}>
          {filterFields}
          <div className="form-grid">
            <Select key={`type:${kind ?? "all"}`} name="goal type" label="Type" value={kind === "okrs" ? "OKR" : "GOAL"} values={[{ value: "GOAL", label: "Individual goal" }, { value: "OKR", label: "Objective with key results" }]} />
            <Select name="goal template" label="Goal library template" values={templates.map((template) => ({ value: template.id, label: template.title }))} required={false} placeholder="No template" />
            <Staff key={`owner:${employeeFilter ?? "all"}`} staff={ownerId && !employeeFilter ? assignmentStaff.filter((person) => person.id !== ownerId) : assignmentStaff} required={!ownerId || !!employeeFilter} placeholder={ownerId && !employeeFilter ? "Assign to yourself" : "Select an employee"} value={employeeFilter} />
            <Input name="goal name" label={templates.length ? "Goal name (blank = use template)" : "Goal name"} required={!templates.length} />
            <Input name="due date" label="Due date" type="date" />
            <Input name="weight" label={templates.length ? "Weight % (blank = use template)" : "Weight % (how much it counts, optional)"} type="number" min={1} max={100} required={false} />
            <Select name="parent goal" label="Parent goal" required={false} placeholder="None" values={parents.map((goal) => ({ value: goal.id, label: `${goal.title} · ${people.get(goal.employeeId) ?? "Employee"}` }))} />
            <Textbox name="details" label={templates.length ? "Details (blank = use template)" : "Details (optional)"} maxLength={1500} required={false} />
          </div>
          <div className="form-actions">
            <Button>Create draft</Button>
            <Link className="button button-secondary" href={filterHref(kind ?? "")}>Cancel</Link>
          </div>
        </form>
      </section>}
      <section className="card form-section" aria-labelledby="goal-list-heading">
        <div className={styles.listHeading}>
          <h2 id="goal-list-heading">{employeeFilter ? `Goals & OKRs for ${people.get(employeeFilter)}` : "Progress"}</h2>
          <nav aria-label="Goal type" className={styles.goalTypes}>
            {filters.map(({ label, value }) => (
              <Link key={value} href={filterHref(value)} aria-current={(kind ?? "") === value ? "page" : undefined}>{label}</Link>
            ))}
          </nav>
        </div>
        {staff.length > 1 && <form action={pagePath} method="get" className={styles.employeeFilter}>
          {kind && <input type="hidden" name="type" value={kind} />}
          <Staff key={`filter:${employeeFilter ?? "all"}`} name="employee" label="Filter by employee" staff={staff} required={false} placeholder="All employees in scope" value={employeeFilter} />
          <Button secondary>Apply filter</Button>
        </form>}
        {goals.length === 0 && <Empty>{employeeFilter || kind ? "No goals or objectives match these filters." : "There are no goals or objectives yet."}</Empty>}
        {goals.length > 0 && <ul className={styles.goalList}>{goals.map((goal) => {
          const isOwner = goal.employeeId === ownerId;
          const ownerActions = isOwner || manager;
          const canApprove = !isOwner && approvers.has(goal.employeeId) && goal.state === "PENDING";
          const editableDraft = ownerActions && (goal.state === "DRAFT" || goal.state === "REJECTED");
          return (
            <li key={goal.id} className={styles.goalCard}>
              <div>
                <div className={styles.goalHeading}><h3>{goal.title}</h3> <span className="badge">{goal.isObjective ? "OKR objective" : "Individual goal"}</span> <TalentStatus value={goal.state} /></div>
                <p className={styles.goalDescription}>{goal.description}</p>
                <small className="cell-meta">{people.get(goal.employeeId)} · Due {employeeDate(goal.dueDate)} · {goal.weight}% weight</small>
                {goal.parent && <small className="cell-meta">Parent goal: {goal.parent.title}</small>}
                <GoalProgress label={goal.isObjective ? "Objective progress" : "Goal progress"} value={goal.progress} />
                {goal.updates.length > 0 && <details className={styles.disclosure}>
                  <summary>Progress history</summary>
                  <ul className="activity-list">{goal.updates.map((update) => <li key={update.id}><span>{update.action === "KEY_RESULT_CHECK_IN" ? "Key result check-in" : update.action.toLowerCase()} · {update.progress}%{update.note && ` · ${update.note}`}</span><small>{formatInstant(update.createdAt, zone)}</small></li>)}</ul>
                </details>}
              </div>
              {goal.isObjective && <KeyResults slug={slug} goalId={goal.id} results={goal.keyResults} editable={editableDraft} checkIn={ownerActions && (goal.state === "APPROVED" || goal.state === "COMPLETE")} employee={employeeFilter} kind={kind} timeZone={zone} />}
              {editableDraft && (!goal.isObjective || goal.keyResults.length > 0) && <form className="form-actions" action={updateGoal.bind(null, slug, goal.id)}>
                {filterFields}
                <input type="hidden" name="current status" value={goal.state} />
                <input type="hidden" name="goal action" value="SUBMIT" />
                <Button secondary>Submit for approval</Button>
              </form>}
              {canApprove && <div className="leave-decision">
                <form action={updateGoal.bind(null, slug, goal.id)}>
                  {filterFields}
                  <input type="hidden" name="current status" value={goal.state} />
                  <input type="hidden" name="goal action" value="APPROVE" />
                  <Button>Approve goal</Button>
                </form>
                <details><summary>Send back…</summary>
                  <form action={updateGoal.bind(null, slug, goal.id)} className="module-form">
                    {filterFields}
                    <input type="hidden" name="current status" value={goal.state} />
                    <input type="hidden" name="goal action" value="REJECT" />
                    <Input name="note" label="What should the employee change?" maxLength={1000} />
                    <Button secondary>Send back to employee</Button>
                  </form>
                </details>
              </div>}
              {ownerActions && !goal.isObjective && goal.state === "APPROVED" && <form action={updateGoal.bind(null, slug, goal.id)} className="form-actions">
                {filterFields}
                <input type="hidden" name="current status" value={goal.state} />
                <input type="hidden" name="goal action" value="PROGRESS" />
                <input type="hidden" name="previous progress" value={goal.progress} />
                <Input name="progress" label="Progress (%)" type="number" min={0} max={100} value={goal.progress} />
                <Input name="note" label="Progress note" maxLength={1000} required={false} />
                <Button secondary>Save progress</Button>
              </form>}
            </li>
          );
        })}</ul>}
      </section>
      {manager && (
        <details className={`card ${styles.library}`} open={libraryError || undefined} key={`${panel ?? ""}:${error ?? ""}:${notice ?? ""}`}>
          <summary>
            <span><LibraryBig size={18} aria-hidden="true" /> Manage goal library</span>
            <ChevronDown size={17} aria-hidden="true" />
          </summary>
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
      )}
    </div>
  );
}
