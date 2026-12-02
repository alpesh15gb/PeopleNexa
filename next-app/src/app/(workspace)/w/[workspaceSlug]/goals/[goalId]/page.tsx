import { formatInstant, workspaceTimeZone } from "@/lib/time-zone";
import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { moduleEmployeeWhere } from "@/lib/module-access";
import { GoalActivity } from "@/modules/talent/goal-card";
import { goalQuery, readGoalFilters, readGoalPage } from "@/modules/talent/goal-filters";
import styles from "@/modules/talent/okr-view.module.css";
import { talentContext, validId } from "@/modules/talent/server";
import { Button, Empty, Select, TalentPage, utcTime } from "@/modules/talent/ui";

export const metadata = { title: "Goal history" };
const pageSize = 20;

export default async function GoalHistory({ params, searchParams }: {
  params: Promise<{ workspaceSlug: string; goalId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ workspaceSlug: slug, goalId }, raw] = await Promise.all([params, searchParams]);
  const { tenantId, workspace } = await talentContext(slug, "goals");
  const zone = await workspaceTimeZone(tenantId);
  if (!validId(goalId)) notFound();
  const goal = await db.goal.findFirst({
    where: { tenantId, id: goalId },
    select: { id: true, title: true, employeeId: true, keyResults: { select: { id: true, title: true, unit: true }, orderBy: { title: "asc" } } },
  });
  if (!goal || !await db.employee.findFirst({
    where: { AND: [moduleEmployeeWhere(workspace, "goals"), { tenantId, id: goal.employeeId }] }, select: { id: true },
  })) notFound();

  const result = typeof raw.result === "string" ? goal.keyResults.find(({ id }) => id === raw.result) : undefined;
  if (raw.result && !result) notFound();
  const base = `/w/${slug}/goals`;
  const listFilters = goalQuery(readGoalFilters(raw));
  const back = `${base}${listFilters.size ? `?${listFilters}` : ""}#goal-${goal.id}`;
  const detail = `${base}/${goal.id}`;
  const updateScope = { tenantId, goalId: goal.id };
  const checkInScope = { tenantId, keyResultId: result?.id };
  const total = result ? await db.goalKeyResultCheckIn.count({ where: checkInScope }) : await db.goalUpdate.count({ where: updateScope });
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(readGoalPage(raw.historyPage), pages);
  const options = { orderBy: [{ createdAt: "desc" as const }, { id: "desc" as const }], take: pageSize, skip: (page - 1) * pageSize };
  const [updates, checkIns] = await Promise.all([
    result ? [] : db.goalUpdate.findMany({ where: updateScope, ...options }),
    result ? db.goalKeyResultCheckIn.findMany({ where: checkInScope, ...options }) : [],
  ]);
  const ids = [...new Set([...updates, ...checkIns].map(({ actorId }) => actorId))];
  const people = ids.length ? await db.user.findMany({
    where: { id: { in: ids }, memberships: { some: { tenantId } } }, select: { id: true, name: true },
  }) : [];
  const actors = new Map(people.map(({ id, name }) => [id, name]));
  const href = (next: number) => {
    const query = new URLSearchParams(listFilters);
    if (result) query.set("result", result.id);
    if (next > 1) query.set("historyPage", String(next));
    return query.size ? `${detail}?${query}` : detail;
  };

  return <TalentPage title={`History · ${goal.title}`} description="Read recorded decisions, attainment updates, and key-result check-ins."
    links={[{ href: back, label: "Back to goals" }]}>
    <section className="card form-section" aria-labelledby="goal-history-heading">
      <h2 id="goal-history-heading">{result ? result.title : "Goal activity"}</h2>
      {goal.keyResults.length > 0 && <form method="get" action={detail} className={styles.employeeFilter} key={result?.id ?? "activity"}>
        {[...listFilters.entries()].map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />)}
        <Select name="result" label="History for" required={false} placeholder="Goal activity" value={result?.id}
          values={goal.keyResults.map(({ id, title }) => ({ value: id, label: title }))} />
        <Button secondary>View history</Button>
      </form>}
      {!total ? <Empty>{result ? "No check-ins have been recorded for this key result." : "No activity has been recorded for this goal."}</Empty>
        : <ul className="activity-list">{result ? checkIns.map((entry) => <li key={entry.id}>
          <span><strong>{entry.previousValue.toString()} to {entry.currentValue.toString()} {result.unit}</strong>
            {entry.note && <span className={styles.activityNote}>{entry.note}</span>}
          </span>
          <small>{actors.get(entry.actorId) ?? "Former workspace member"} · {formatInstant(entry.createdAt, zone)}</small>
        </li>) : updates.map((entry) => <GoalActivity key={entry.id} update={entry} actor={actors.get(entry.actorId)} timeZone={zone} />)}</ul>}
      {pages > 1 && <footer className="table-footer">
        <p>{total} entries · Page {page} of {pages}</p>
        <nav aria-label="History pages" className="pagination">
          {page > 1 && <Link className="button button-secondary" href={href(page - 1)}>Previous</Link>}
          {page < pages && <Link className="button button-secondary" href={href(page + 1)}>Next</Link>}
        </nav>
      </footer>}
    </section>
  </TalentPage>;
}
