import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { canReview, canSubmit, displayDay, displayMinutes, getModule, isUuid, isoDate, personName, plusDays, readStaff } from "@/modules/workforce/common";
import { WorkforceForm } from "@/modules/workforce/form";
import { addTimeEntry, changeTimesheet, editTimeEntry, removeTimeEntry, reviewTimesheet } from "@/modules/workforce/time-actions";
import { formatClock } from "@/modules/workforce/clock";
import { TimeEntryForm } from "@/modules/workforce/time-entry-form";
import { currentWorkDate, timeEntryRevision } from "@/modules/workforce/timesheet-entries";
import { canReviewTimesheets, readTimesheetFilters, timesheetListHref, timesheetQuery } from "@/modules/workforce/timesheet-queue";
import { Empty, Field, Panel, Status, WorkforceHeader } from "@/modules/workforce/view";
import styles from "./timesheet.module.css";

const weekDay = new Intl.DateTimeFormat("en", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
const chipWeekday = new Intl.DateTimeFormat("en", { weekday: "short", timeZone: "UTC" });
const chipDate = new Intl.DateTimeFormat("en", { day: "numeric", month: "short", timeZone: "UTC" });

export default async function TimesheetPage({ params, searchParams }: {
  params: Promise<{ workspaceSlug: string; sheetId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ workspaceSlug: slug, sheetId }, query] = await Promise.all([params, searchParams]);
  const context = await getModule(slug, "time");
  if (!isUuid(sheetId)) notFound();
  const tenantId = context.tenant.id;
  const staff = await readStaff(context, "time");
  const sheet = await db.timesheet.findFirst({
    where: { tenantId, id: sheetId, employeeId: { in: staff.map((person) => person.id) } },
    include: { entries: { include: { project: { select: { name: true, active: true } } }, orderBy: [{ date: "asc" }, { id: "asc" }] } },
  });
  if (!sheet || (sheet.state === "DRAFT" && sheet.employeeId !== context.membership.employeeId)) notFound();
  const employee = staff.find((person) => person.id === sheet.employeeId);
  const own = sheet.employeeId === context.membership.employeeId;
  const edit = own && canSubmit(context, "time") && (sheet.state === "DRAFT" || sheet.state === "RETURNED");
  const review = canReview(context, "time", employee) && sheet.state === "SUBMITTED";
  const filters = { ...readTimesheetFilters(query), queue: own ? undefined : "review" as const };
  const backLabel = own ? "My timesheets" : canReviewTimesheets(context) ? "Back to team review" : "Back to team timesheets";
  const selectedEntry = typeof query.edit === "string" && isUuid(query.edit) ? query.edit.toLowerCase() : null;
  const entryToEdit = edit && selectedEntry ? sheet.entries.find((entry) => entry.id === selectedEntry) : undefined;
  const [projects, settings] = await Promise.all([
    edit ? db.workProject.findMany({ where: { tenantId, active: true }, orderBy: { name: "asc" } }) : [],
    edit ? db.organizationSettings.findUnique({ where: { tenantId }, select: { timeZone: true } }) : null,
  ]);
  const timeZone = settings?.timeZone ?? "UTC";
  const today = currentWorkDate(timeZone);
  const end = plusDays(sheet.weekStart, 6);
  const lastAvailableDay = today < end ? today : end;
  const maxDate = entryToEdit && entryToEdit.date > lastAvailableDay ? entryToEdit.date : lastAvailableDay;
  const sheetPath = `${timesheetListHref(slug)}/${sheetId}`;
  const entryHref = (entryId?: string) => {
    const params = timesheetQuery(filters);
    if (entryId) params.set("edit", entryId);
    return `${sheetPath}${params.size ? `?${params}` : ""}#time-entry-form`;
  };
  const days = Array.from({ length: 7 }, (_, index) => plusDays(sheet.weekStart, index));
  const minutesByDay = new Map(days.map((date) => [isoDate(date), 0]));
  let totalMinutes = 0;
  for (const entry of sheet.entries) {
    const date = isoDate(entry.date);
    minutesByDay.set(date, (minutesByDay.get(date) ?? 0) + entry.minutes);
    totalMinutes += entry.minutes;
  }
  // Start on the first day this week with nothing logged, so "Save hours" fills the next gap.
  const firstEmptyDay = days.find((date) => date <= lastAvailableDay && !(minutesByDay.get(isoDate(date)) ?? 0)) ?? lastAvailableDay;
  const entryDays = days.map((date) => ({
    value: isoDate(date), weekday: chipWeekday.format(date), date: chipDate.format(date),
    future: date > maxDate, recorded: minutesByDay.get(isoDate(date)) ?? 0,
  }));
  const entryAction = entryToEdit
    ? editTimeEntry.bind(null, slug, sheetId, entryToEdit.id, timeEntryRevision(entryToEdit))
    : addTimeEntry.bind(null, slug, sheetId);
  const availableProjects = entryToEdit?.projectId && entryToEdit.project && !entryToEdit.project.active
    ? [{ id: entryToEdit.projectId, ...entryToEdit.project }, ...projects] : projects;
  const guidance = own && (sheet.state === "SUBMITTED" ? "Your timesheet is waiting for review."
    : sheet.state === "APPROVED" ? "These hours have been approved."
      : edit && sheet.state === "RETURNED" ? "Update your entries and submit the timesheet again."
        : edit && sheet.entries.length === 0 ? "Add working time below to get your timesheet ready for review."
          : edit ? "Check your recorded time before submitting this week." : null);
  return <div className="page-stack">
    <WorkforceHeader area="Timesheets" title={own ? "My timesheet" : `Timesheet · ${personName(employee)}`} description={`${displayDay(sheet.weekStart)} – ${displayDay(end)}`}
      links={[{ label: backLabel, href: timesheetListHref(slug, filters) }]} />
    <Panel title="Submission status">
      <Status state={sheet.state} />
      {guidance && <p className="muted">{guidance}</p>}
      {sheet.reviewNote && <div className={styles.reviewNote}>
        <strong>{sheet.state === "RETURNED" ? "Reason for return" : "Review note"}</strong>
        <p>{sheet.reviewNote}</p>
      </div>}
    </Panel>
    <section className="card" aria-labelledby="weekly-hours-title">
      <div className="section-heading"><h2 id="weekly-hours-title">Weekly hours</h2></div>
      <dl className={styles.weeklyHours}>
        {days.map((date) => <div key={isoDate(date)}>
          <dt><time dateTime={isoDate(date)}>{weekDay.format(date)}</time></dt>
          <dd>{displayMinutes(minutesByDay.get(isoDate(date)) ?? 0)}</dd>
        </div>)}
        <div className={styles.weekTotal}><dt>Week total</dt><dd>{displayMinutes(totalMinutes)}</dd></div>
      </dl>
    </section>
    {edit && <section className="card form-section" id="time-entry-form" aria-labelledby="time-entry-title">
      <h2 id="time-entry-title">{entryToEdit ? "Edit time entry" : "Add working time"}</h2>
      {entryToEdit && <p><Link href={entryHref()}>Cancel editing</Link></p>}
      <TimeEntryForm key={entryToEdit?.id ?? "new"} action={entryAction} editing={Boolean(entryToEdit)}
        days={entryDays} projects={availableProjects}
        initial={{
          date: isoDate(entryToEdit?.date ?? firstEmptyDay), projectId: entryToEdit?.projectId ?? "",
          activity: entryToEdit?.activity ?? "", comment: entryToEdit?.comment ?? "",
          hours: entryToEdit && !entryToEdit.startTime ? String(Math.floor(entryToEdit.minutes / 60)) : "",
          remainingMinutes: entryToEdit && !entryToEdit.startTime ? String(entryToEdit.minutes % 60) : "",
          startTime: entryToEdit?.startTime ?? "", endTime: entryToEdit?.endTime ?? "",
          breakMinutes: entryToEdit?.startTime ? String(entryToEdit.breakMinutes) : "",
        }} />
    </section>}
    <section className="card" aria-labelledby="entries-title">
      <div className="section-heading"><h2 id="entries-title">Daily entries</h2></div>
      {sheet.entries.length ? <div className="table-wrap"><table className="data-table">
        <thead><tr><th scope="col">Day and hours</th><th scope="col">Activity</th><th scope="col">Time</th>{edit && <th scope="col">Action</th>}</tr></thead>
        <tbody>{sheet.entries.map((entry) => <tr key={entry.id}>
          <td>{displayDay(entry.date)}{entry.startTime && entry.endTime && <><br /><strong>{formatClock(entry.startTime)} – {formatClock(entry.endTime)}</strong>
            {entry.breakMinutes > 0 && <small> · {displayMinutes(entry.breakMinutes)} break</small>}</>}</td>
          <td><strong>{entry.activity}</strong>{entry.project && <><br /><small>{entry.project.name}</small></>}
          {entry.comment && <p>{entry.comment}</p>}</td><td>{displayMinutes(entry.minutes)}</td>
          {edit && <td>
            <Link href={entryHref(entry.id)} aria-label={`Edit ${entry.activity} on ${displayDay(entry.date)}`}>Edit</Link>
            <WorkforceForm action={removeTimeEntry.bind(null, slug, sheetId, entry.id)} submit="Remove" compact />
          </td>}
        </tr>)}</tbody>
      </table></div> : <Empty>No working time recorded yet.</Empty>}
    </section>
    {edit && sheet.entries.length > 0 && <Panel title={sheet.state === "RETURNED" ? "Resubmit for review" : "Submit this week"}>
      <WorkforceForm action={changeTimesheet.bind(null, slug, sheetId, "SUBMITTED")} submit={`Submit ${displayMinutes(totalMinutes)} for review`} />
    </Panel>}
    {review && <Panel title="Review this timesheet">
      <WorkforceForm action={reviewTimesheet.bind(null, slug, sheetId, "APPROVED", filters)} submit="Approve timesheet" />
      <details className={styles.returnDetails}>
        <summary className="button button-secondary">Return for corrections</summary>
        <WorkforceForm action={reviewTimesheet.bind(null, slug, sheetId, "RETURNED", filters)} submit="Send back" compact>
          <Field label="Reason for returning"><textarea name="note" rows={2} maxLength={1000} required /></Field>
        </WorkforceForm>
      </details>
    </Panel>}
  </div>;
}
