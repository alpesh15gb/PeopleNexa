import type { Prisma } from "@prisma/client";
import Link from "next/link";
import { db } from "@/lib/db";
import {
  canManage, canSubmit, displayDay, displayMinutes, getModule, isoDate, parseDay, personName, plusDays, readStaff, weekRangeLabel, weekStart,
} from "@/modules/workforce/common";
import { WorkforceForm } from "@/modules/workforce/form";
import { createTimesheet } from "@/modules/workforce/time-actions";
import { currentWorkDate } from "@/modules/workforce/timesheet-entries";
import {
  canReviewTimesheets, readTimesheetFilters, timesheetListHref, timesheetQuery, timesheetReviewWhere,
} from "@/modules/workforce/timesheet-queue";
import { Empty, Field, Panel, Status, WorkforceHeader } from "@/modules/workforce/view";

const pageSize = 20;
const states = ["SUBMITTED", "RETURNED", "APPROVED"] as const;
const statusLabels = {
  SUBMITTED: "Needs review", RETURNED: "Returned for corrections", APPROVED: "Approved", ALL: "All submitted statuses",
} as const;

export default async function TimesheetsPage({ params, searchParams }: {
  params: Promise<{ workspaceSlug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ workspaceSlug: slug }, query] = await Promise.all([params, searchParams]);
  const context = await getModule(slug, "time");
  const tenantId = context.tenant.id;
  const userEmployeeId = context.membership.employeeId;
  const canStart = canSubmit(context, "time");
  const canDecide = canReviewTimesheets(context);
  const [staff, settings] = await Promise.all([
    readStaff(context, "time"),
    userEmployeeId ? db.organizationSettings.findUnique({ where: { tenantId }, select: { timeZone: true } }) : null,
  ]);
  const byId = new Map(staff.map((person) => [person.id, person]));
  const myEmployeeId = userEmployeeId && byId.has(userEmployeeId) ? userEmployeeId : null;
  const canSeeTeam = canDecide || staff.some((person) => person.id !== userEmployeeId);
  const parsed = readTimesheetFilters(query);
  const review = canSeeTeam && (parsed.queue === "review" || !myEmployeeId);
  const filters = { ...parsed, queue: review ? "review" as const : undefined };
  const path = timesheetListHref(slug);
  const cleanReview = { queue: "review" as const, status: "SUBMITTED" as const, page: 1 };
  const reviewHref = timesheetListHref(slug, cleanReview);
  const monday = weekStart(currentWorkDate(settings?.timeZone ?? "UTC"));
  const where: Prisma.TimesheetWhereInput = review ? {
    ...(canDecide ? timesheetReviewWhere(context, staff) : {
      tenantId,
      employeeId: { in: staff.filter((person) => person.id !== userEmployeeId).map(({ id }) => id) },
    }),
    state: filters.status === "ALL" ? { in: [...states] } : filters.status,
    weekStart: filters.week ? parseDay(filters.week) ?? undefined : undefined,
  } : {
    tenantId,
    employeeId: myEmployeeId ?? { in: [] },
    weekStart: { not: monday },
  };
  const [current, total] = await Promise.all([
    !review && myEmployeeId ? db.timesheet.findUnique({
      where: { tenantId_employeeId_weekStart: { tenantId, employeeId: myEmployeeId, weekStart: monday } },
      select: { id: true, state: true },
    }) : null,
    db.timesheet.count({ where }),
  ]);
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(filters.page, pages);
  const sheets = await db.timesheet.findMany({
    where, include: { entries: { select: { minutes: true } } },
    orderBy: review && filters.status === "SUBMITTED"
      ? [{ submittedAt: { sort: "asc", nulls: "last" } }, { id: "asc" }]
      : [{ weekStart: "desc" }, { updatedAt: "desc" }, { id: "asc" }],
    skip: (page - 1) * pageSize, take: pageSize,
  });
  const pageHref = (next: number) => timesheetListHref(slug, { ...filters, page: next });
  const listQuery = timesheetQuery({ ...filters, page }).toString();
  const teamLabel = canDecide ? "Team review" : "Team timesheets";
  const listTitle = !review ? "Past timesheets" : !canDecide && filters.status === "SUBMITTED" ? "Submitted timesheets" : statusLabels[filters.status];
  const links = [
    ...(review && canDecide ? [{ label: "Back to inbox", href: `/w/${slug}/inbox` }] : []),
    ...(canManage(context, "time") ? [{ label: "Project setup", href: `${path}/projects` }] : []),
  ];
  const decision = review && canDecide
    ? query.decision === "approved" ? "Timesheet approved." : query.decision === "returned" ? "Timesheet returned for corrections." : null
    : null;

  return <div className="page-stack">
    <WorkforceHeader area="Workforce" title={review ? teamLabel : "Timesheets"}
      description={review ? "Find team timesheets and see where each one stands." : "Record the hours you work each day (for example 9 AM – 6 PM), then submit each week for review."}
      links={links} />
    {myEmployeeId && canSeeTeam && <nav className="card profile-tabs" aria-label="Timesheet views">
      <Link href={path} aria-current={!review ? "page" : undefined}>My timesheets</Link>
      <Link href={reviewHref} aria-current={review ? "page" : undefined}>{teamLabel}</Link>
    </nav>}
    {decision && <p className="form-success" role="status">{decision}</p>}
    {!review && <Panel title="This week">
      <p>{weekRangeLabel(monday)}</p>
      {current ? <>
        <p><Status state={current.state} /></p>
        <div className="form-actions">
          <Link className="button button-primary" href={`${path}/${current.id}`}>
            {current.state === "RETURNED" ? "Correct this timesheet" : "Open this week"}
          </Link>
        </div>
      </> : canStart ? <WorkforceForm action={createTimesheet.bind(null, slug)} submit="Start this week">
        <input name="weekStart" type="hidden" value={isoDate(monday)} />
      </WorkforceForm> : <p className="muted">{myEmployeeId ? "Your current access lets you view your timesheets." :
        "Ask your administrator to link your employee record so you can log hours."}</p>}
    </Panel>}
    <section className="card" aria-labelledby="time-sheets">
      <div className="section-heading"><h2 id="time-sheets">{listTitle}</h2>
        {review && (filters.week || filters.status !== cleanReview.status) &&
          <Link href={reviewHref} className="button button-secondary">Clear filters</Link>}
      </div>
      {review && <form action={path} className="filter-bar">
        <input name="queue" type="hidden" value="review" />
        <Field label="Week containing"><input name="week" type="date" defaultValue={filters.week ?? ""} /></Field>
        <div className="field">
          <label htmlFor="timesheet-status">Status</label>
          <select id="timesheet-status" name="status" defaultValue={filters.status}>
            <option value="SUBMITTED">{canDecide ? "Needs review" : "Submitted"}</option>
            <option value="RETURNED">Returned for corrections</option>
            <option value="APPROVED">Approved</option>
            <option value="ALL">All submitted statuses</option>
          </select>
        </div>
        <button className="button button-secondary">Apply filters</button>
      </form>}
      {sheets.length ? <div className="table-wrap"><table className="data-table">
        <thead><tr>{review && <th scope="col">Employee</th>}<th scope="col">Week</th><th scope="col">Recorded time</th><th scope="col">Status</th><th scope="col">Action</th></tr></thead>
        <tbody>{sheets.map((sheet) => {
          const label = review && canDecide && sheet.state === "SUBMITTED" ? "Review timesheet" : "Open timesheet";
          const person = personName(byId.get(sheet.employeeId));
          const week = weekRangeLabel(sheet.weekStart);
          return <tr key={sheet.id}>
            {review && <td>{person}</td>}<td>{week}</td>
            <td>{displayMinutes(sheet.entries.reduce((sum, row) => sum + row.minutes, 0))}</td>
            <td><Status state={sheet.state} /></td>
            <td><Link href={`${path}/${sheet.id}${listQuery ? `?${listQuery}` : ""}`}>
              {label}<span className="sr-only"> for {review ? `${person}, ` : ""}week of {week}</span>
            </Link></td>
          </tr>;
        })}</tbody>
      </table></div> : <Empty>{!review ? "Past weeks will appear here once you start a timesheet." :
        filters.week || filters.status !== cleanReview.status ? "No team timesheets match these filters." :
          canDecide ? "You’re all caught up. New submissions will appear here." : "No team timesheets are available."}</Empty>}
      {total > 0 && <footer className="table-footer">
        <p>{total} {total === 1 ? "timesheet" : "timesheets"} · Page {page} of {pages}</p>
        {pages > 1 && <nav className="pagination" aria-label="Timesheet pages">
          {page > 1 && <Link className="button button-secondary" href={pageHref(page - 1)}>Previous</Link>}
          {page < pages && <Link className="button button-secondary" href={pageHref(page + 1)}>Next</Link>}
        </nav>}
      </footer>}
    </section>
    {!review && canStart && <details className="card form-section">
      <summary>Start a past week</summary>
      <WorkforceForm action={createTimesheet.bind(null, slug)} submit="Open week">
        <Field label="Week containing"><input name="weekStart" type="date" defaultValue={isoDate(plusDays(monday, -7))}
          max={isoDate(plusDays(monday, -1))} required /></Field>
      </WorkforceForm>
    </details>}
  </div>;
}
