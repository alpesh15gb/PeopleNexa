import { formatInstant } from "@/lib/time-zone";
import type { Goal, Prisma } from "@prisma/client";
import Link from "next/link";
import { employeeDate } from "@/lib/presentation";
import { updateGoal } from "./development-actions";
import { goalQuery, type GoalFilters } from "./goal-filters";
import { goalOutcomeNames, goalStateNames, isEditableGoal } from "./goal-lifecycle";
import { GoalFilterFields, GoalProgress, KeyResults } from "./okr-view";
import styles from "./okr-view.module.css";
import { Button, Input, Select, Textbox, utcTime } from "./ui";

export const goalCardInclude = {
  parent: { select: { id: true, title: true, employeeId: true, alignable: true, state: true } },
  period: { select: { name: true } },
  updates: { orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 3 },
  keyResults: {
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    include: {
      checkIns: {
        select: { id: true, actorId: true, createdAt: true, previousValue: true, currentValue: true, note: true },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 3,
      },
    },
  },
} satisfies Prisma.GoalInclude;

type GoalCardRecord = Prisma.GoalGetPayload<{ include: typeof goalCardInclude }>;
type Choice = { value: string; label: string };
const activityNames: Record<string, string> = {
  CREATE: "Draft created", EDIT: "Draft edited", SUBMIT: "Submitted for review", WITHDRAW: "Withdrawn to draft",
  APPROVE: "Approved", RETURN: "Returned for changes", REJECT: "Returned for changes",
  PROGRESS: "Progress recorded", CLOSE: "Closed", REOPEN: "Reopened", KEY_RESULT_CHECK_IN: "Key result check-in",
  EDIT_KEY_RESULT: "Key result definition edited", ADD_KEY_RESULT: "Key result added", REMOVE_KEY_RESULT: "Key result removed",
};

export function GoalActivity({ update, actor, timeZone = "UTC" }: {
  update: { action: string; createdAt: Date; progress: number; note: string; outcome: Goal["outcome"]; effectiveDate: Date | null };
  actor?: string;
  timeZone?: string;
}) {
  return <li>
    <span>
      <strong>{activityNames[update.action] ?? "Goal update"}</strong> · {update.progress}% attainment
      {update.outcome && <> · {goalOutcomeNames[update.outcome]}</>}
      {update.effectiveDate && <> · {employeeDate(update.effectiveDate)}</>}
      {update.note && <span className={styles.activityNote}>{update.note}</span>}
    </span>
    <small>{actor ?? "Former workspace member"} · {formatInstant(update.createdAt, timeZone)}</small>
  </li>;
}

function ActionFields({ goal, action, filters }: { goal: GoalCardRecord; action: string; filters: GoalFilters }) {
  return <>
    <GoalFilterFields {...filters} />
    <input type="hidden" name="current status" value={goal.state} />
    <input type="hidden" name="goal version" value={goal.version} />
    <input type="hidden" name="goal action" value={action} />
  </>;
}

export function DraftFields({ goal, parents, periods }: { goal?: Goal; parents: Choice[]; periods: Choice[] }) {
  return <>
    <div className="form-grid">
      <Input name="goal name" label={goal ? "Goal name" : "Goal name (blank = use the chosen template)"} value={goal?.title} required={!!goal} />
      <Input name="due date" label="Due date" type="date" value={goal?.dueDate.toISOString().slice(0, 10)} />
      <Input name="weight" label={goal ? "Weight (%)" : "Weight % — how much it counts (optional)"} type="number" min={1} max={100} value={goal?.weight} required={!!goal} />
      <Select name="goal period" label="Planning period" values={periods} required={false} placeholder="No planning period" value={goal?.periodId ?? undefined} />
      <Select name="parent goal" label="Align with" values={parents} required={false} placeholder="No alignment" value={goal?.parentId ?? undefined} />
      <Textbox name="details" label={goal ? "Goal details" : "Details (optional)"} maxLength={1500} value={goal?.description} required={!!goal} />
    </div>
    <label className={styles.checkOption}>
      <input type="checkbox" name="share for alignment" defaultChecked={goal?.alignable} />
      Let direct reports align to this goal once it is active
    </label>
  </>;
}

export function GoalCard({ slug, goal, employeeName, parentTitle, parents, periods, actors, filters, ownerActions, review, today, timeZone = "UTC" }: {
  timeZone?: string;
  slug: string;
  goal: GoalCardRecord;
  employeeName: string;
  parentTitle?: string;
  parents: Choice[];
  periods: Choice[];
  actors: ReadonlyMap<string, string>;
  filters: GoalFilters;
  ownerActions: boolean;
  review: boolean;
  today: string;
}) {
  const action = updateGoal.bind(null, slug, goal.id);
  const draft = ownerActions && isEditableGoal(goal.state);
  const active = ownerActions && goal.state === "APPROVED";
  const latestReason = goal.state === "REJECTED"
    ? goal.updates.find(({ action }) => action === "RETURN" || action === "REJECT")?.note
    : undefined;
  const query = goalQuery(filters).toString();
  const historyPath = `/w/${slug}/goals/${goal.id}${query ? `?${query}` : ""}`;
  return <li className={styles.goalCard} id={`goal-${goal.id}`}>
    <div className={styles.goalHeading}>
      <h3>{goal.title}</h3>
      <span className="badge">{goal.isObjective ? "OKR objective" : "Individual goal"}</span>
      <span className={`badge ${goal.state === "APPROVED" ? "badge-active" : ""}`}>{goalStateNames[goal.state]}</span>
    </div>
    <p className={styles.goalDescription}>{goal.description}</p>
    <small className="cell-meta">{employeeName} · Due {employeeDate(goal.dueDate)} · {goal.weight}% weight{goal.period && <> · {goal.period.name}</>}</small>
    {parentTitle && <small className="cell-meta">Aligned with {parentTitle}</small>}
    {latestReason && <p className={styles.activityNote}><strong>Return reason</strong> {latestReason}</p>}
    {goal.state === "COMPLETE" && <p className={styles.activityNote}>
      {goal.outcome && goal.closedOn ? <><strong>{goalOutcomeNames[goal.outcome]}</strong> · {employeeDate(goal.closedOn)}</> : "Legacy completion"}
    </p>}
    <GoalProgress label={goal.isObjective ? "Objective attainment" : "Goal attainment"} value={goal.progress} />
    {goal.updates.length > 0 && <details className={styles.disclosure}>
      <summary>Recent activity</summary>
      <ul className="activity-list">{goal.updates.map((update) => <GoalActivity key={update.id} update={update} actor={actors.get(update.actorId)} timeZone={timeZone} />)}</ul>
    </details>}
    <Link className={styles.historyLink} href={historyPath}>View full history</Link>
    {draft && <details className={styles.disclosure}>
      <summary>Edit draft</summary>
      <form action={action} className={styles.action}>
        <ActionFields goal={goal} action="EDIT" filters={filters} />
        <DraftFields goal={goal} periods={periods} parents={parents} />
        <div className="form-actions"><Button secondary>Save draft changes</Button></div>
      </form>
    </details>}
    {goal.isObjective && <KeyResults slug={slug} goalId={goal.id} results={goal.keyResults}
      editable={draft} checkIn={active} filters={filters} actorNames={actors} timeZone={timeZone} />}
    {draft && (!goal.isObjective || goal.keyResults.length > 0) && <form className="form-actions" action={action}>
      <ActionFields goal={goal} action="SUBMIT" filters={filters} />
      <Button secondary>Submit for review</Button>
    </form>}
    {ownerActions && goal.state === "PENDING" && <details className={styles.disclosure}>
      <summary>Withdraw submission</summary>
      <form action={action} className={styles.action}>
        <ActionFields goal={goal} action="WITHDRAW" filters={filters} />
        <Textbox name="note" label="Withdrawal reason" maxLength={1000} />
        <div className="form-actions"><Button secondary>Withdraw to draft</Button></div>
      </form>
    </details>}
    {review && goal.state === "PENDING" && <>
      <form action={action} className="form-actions">
        <ActionFields goal={goal} action="APPROVE" filters={filters} />
        <Button>Approve goal</Button>
      </form>
      <details className={styles.disclosure}>
        <summary>Return for changes</summary>
        <form action={action} className={styles.action}>
          <ActionFields goal={goal} action="RETURN" filters={filters} />
          <Textbox name="note" label="Return reason" maxLength={1000} />
          <div className="form-actions"><Button secondary>Return goal</Button></div>
        </form>
      </details>
    </>}
    {active && !goal.isObjective && <details className={styles.disclosure}>
      <summary>Record progress</summary>
      <form action={action} className="form-actions">
        <ActionFields goal={goal} action="PROGRESS" filters={filters} />
        <Input name="progress" label="Progress (%)" type="number" min={0} max={100} value={goal.progress} />
        <Input name="note" label="Progress note" maxLength={1000} required={false} />
        <Button secondary>Save progress</Button>
      </form>
    </details>}
    {active && <details className={styles.disclosure}>
      <summary>Close goal</summary>
      <form action={action} className={styles.action}>
        <ActionFields goal={goal} action="CLOSE" filters={filters} />
        <div className="form-grid">
          <Select name="outcome" label="Outcome" values={Object.entries(goalOutcomeNames).map(([value, label]) => ({ value, label }))} />
          <label className="field">Outcome date<input name="outcome date" type="date" defaultValue={today} max={today} required /></label>
          <Textbox name="note" label="Outcome explanation" maxLength={1000} />
        </div>
        <div className="form-actions"><Button secondary>Record outcome and close</Button></div>
      </form>
    </details>}
    {ownerActions && goal.state === "COMPLETE" && <details className={styles.disclosure}>
      <summary>Reopen goal</summary>
      <form action={action} className={styles.action}>
        <ActionFields goal={goal} action="REOPEN" filters={filters} />
        <Textbox name="note" label="Reopening reason" maxLength={1000} />
        <div className="form-actions"><Button secondary>Reopen and resume tracking</Button></div>
      </form>
    </details>}
  </li>;
}
