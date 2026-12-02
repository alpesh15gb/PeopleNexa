import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { formatClock } from "@/modules/workforce/clock";
import {
  canReview, canSubmit, displayMinutes, getModule, isUuid, isoDate, personName, plusDays, readStaff, weekRangeLabel,
} from "@/modules/workforce/common";
import { WorkforceForm } from "@/modules/workforce/form";
import { addTimeEntry, changeTimesheet, removeTimeEntry } from "@/modules/workforce/time-actions";
import { TimeEntryForm } from "@/modules/workforce/time-entry-form";
import { Field, Panel, Status, WorkforceHeader } from "@/modules/workforce/view";

const weekdayName = new Intl.DateTimeFormat("en", { weekday: "short", timeZone: "UTC" });
const dayMonth = new Intl.DateTimeFormat("en", { day: "numeric", month: "short", timeZone: "UTC" });

const guidance: Record<string, string> = {
  DRAFT: "Add your working hours for each day, then submit the week for review.",
  RETURNED: "Your reviewer sent this week back. Fix the hours below and submit again.",
  SUBMITTED: "Submitted and waiting for review. You can't change it unless it is returned.",
  APPROVED: "Approved. This week is locked.",
};

export default async function TimesheetPage({ params }: { params: Promise<{ workspaceSlug: string; sheetId: string }> }) {
  const { workspaceSlug: slug, sheetId } = await params;
  const context = await getModule(slug, "time");
  if (!isUuid(sheetId)) notFound();
  const tenantId = context.tenant.id;
  const staff = await readStaff(context, "time");
  const sheet = await db.timesheet.findFirst({
    where: { tenantId, id: sheetId, employeeId: { in: staff.map((person) => person.id) } },
    include: { entries: { include: { project: { select: { name: true } } }, orderBy: [{ date: "asc" }, { startTime: "asc" }] } },
  });
  if (!sheet) notFound();
  const employee = staff.find((person) => person.id === sheet.employeeId);
  const own = sheet.employeeId === context.membership.employeeId && canSubmit(context, "time");
  const edit = own && (sheet.state === "DRAFT" || sheet.state === "RETURNED");
  const review = canReview(context, "time", employee) && sheet.state === "SUBMITTED";
  const projects = edit ? await db.workProject.findMany({ where: { tenantId, active: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }) : [];
  const total = sheet.entries.reduce((sum, entry) => sum + entry.minutes, 0);
  const now = new Date();
  const today = isoDate(now);

  const days = Array.from({ length: 7 }, (_, index) => {
    const date = plusDays(sheet.weekStart, index);
    const value = isoDate(date);
    const entries = sheet.entries.filter((entry) => isoDate(entry.date) === value);
    return { value, date, entries, minutes: entries.reduce((sum, entry) => sum + entry.minutes, 0), future: date > now };
  });
  const daysWorked = days.filter((day) => day.minutes > 0).length;
  const initialDay = days.find((day) => day.value === today && !day.minutes)?.value
    ?? days.find((day) => !day.future && !day.minutes)?.value;

  return <div className="page-stack">
    <WorkforceHeader area="Time Tracking" title={own ? "My timesheet" : `Timesheet · ${personName(employee)}`}
      description={`Week of ${weekRangeLabel(sheet.weekStart)}`}
      links={[{ label: "All timesheets", href: `/w/${slug}/time` }]} />

    <section className="card timesheet-summary" aria-label="Week summary">
      <div className="timesheet-stats">
        <div><small>Status</small><Status state={sheet.state} /></div>
        <div><small>Total this week</small><strong>{displayMinutes(total)}</strong></div>
        <div><small>Days worked</small><strong>{daysWorked} of 7</strong></div>
      </div>
      <p className="muted">{own ? guidance[sheet.state] : sheet.state === "SUBMITTED" && review
        ? "Check the hours below, then approve or return the week with a note." : guidance[sheet.state]}</p>
      {sheet.reviewNote && <p className="review-note"><strong>Reviewer note:</strong> {sheet.reviewNote}</p>}
      {edit && sheet.entries.length > 0 && <WorkforceForm action={changeTimesheet.bind(null, slug, sheetId, "SUBMITTED")}
        submit={`Submit ${displayMinutes(total)} for review`} />}
      {review && <div className="review-actions">
        <WorkforceForm action={changeTimesheet.bind(null, slug, sheetId, "APPROVED")} submit="Approve timesheet" />
        <details className="optional-details"><summary>Return for corrections</summary>
          <WorkforceForm action={changeTimesheet.bind(null, slug, sheetId, "RETURNED")} submit="Return to employee">
            <Field label="What needs to change?"><input name="note" maxLength={1000} required /></Field>
          </WorkforceForm>
        </details>
      </div>}
    </section>

    {edit && <Panel title="Add working hours">
      <TimeEntryForm action={addTimeEntry.bind(null, slug, sheetId)} projects={projects} initialDay={initialDay}
        days={days.map((day) => ({ value: day.value, weekday: weekdayName.format(day.date), date: dayMonth.format(day.date), future: day.future, recorded: day.minutes }))} />
    </Panel>}

    <section className="card" aria-labelledby="week-title">
      <div className="section-heading"><h2 id="week-title">Day by day</h2></div>
      <ol className="timesheet-week">
        {days.map((day) => <li key={day.value} className={day.value === today ? "is-today" : undefined}>
          <div className="timesheet-day">
            <strong>{weekdayName.format(day.date)}</strong>
            <small>{dayMonth.format(day.date)}{day.value === today ? " · Today" : ""}</small>
          </div>
          <div className="timesheet-entries">
            {day.entries.length ? day.entries.map((entry) => <div key={entry.id} className="timesheet-entry">
              <div>
                <strong>{entry.startTime && entry.endTime ? `${formatClock(entry.startTime)} – ${formatClock(entry.endTime)}` : "Hours only"}</strong>
                {entry.breakMinutes > 0 && <small> · {displayMinutes(entry.breakMinutes)} break</small>}
                <small className="cell-meta">{entry.activity}{entry.project ? ` · ${entry.project.name}` : ""}</small>
                {entry.comment && <small className="cell-meta">“{entry.comment}”</small>}
              </div>
              {day.entries.length > 1 && <span className="entry-hours">{displayMinutes(entry.minutes)}</span>}
              {edit && <WorkforceForm action={removeTimeEntry.bind(null, slug, sheetId, entry.id)} submit="Remove" compact />}
            </div>) : <span className="muted">{day.future ? "Upcoming" : "No hours recorded"}</span>}
          </div>
          <div className="timesheet-day-total">{day.minutes ? displayMinutes(day.minutes) : "—"}</div>
        </li>)}
      </ol>
      <div className="table-footer"><span>Week total</span><strong>{displayMinutes(total)}</strong></div>
    </section>
  </div>;
}
