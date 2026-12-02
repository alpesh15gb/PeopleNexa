import Link from "next/link";
import { db } from "@/lib/db";
import { canManage, displayDay, displayMinutes, getModule, isoDate, parseDay, personName, plusDays, readStaff, weekStart } from "@/modules/workforce/common";
import { WorkforceForm } from "@/modules/workforce/form";
import { cancelShift, createShift, publishWeek } from "@/modules/workforce/roster-actions";
import { dayBoundary, displayShiftTime, localDate, localWeek } from "@/modules/workforce/roster-time";
import { Empty, Field, Panel, StaffSelect, Status, WorkforceHeader } from "@/modules/workforce/view";

export default async function RosterPage({ params, searchParams }: {
  params: Promise<{ workspaceSlug: string }>; searchParams: Promise<{ at?: string; view?: string }>;
}) {
  const { workspaceSlug: slug } = await params;
  const query = await searchParams;
  const context = await getModule(slug, "roster");
  const tenantId = context.tenant.id;
  const manage = canManage(context, "roster");
  const [staff, settings, locations] = await Promise.all([
    readStaff(context, "roster"),
    db.organizationSettings.findUnique({ where: { tenantId }, select: { timeZone: true } }),
    manage ? db.organizationEntry.findMany({ where: { tenantId, kind: "LOCATION", archivedAt: null }, select: { id: true, name: true }, orderBy: { name: "asc" } }) : [],
  ]);
  const byId = new Map(staff.map((person) => [person.id, person]));
  const timeZone = settings?.timeZone ?? "UTC";
  const chosen = (typeof query.at === "string" && parseDay(query.at)) || localWeek(timeZone);
  const month = query.view === "month";
  const start = month ? new Date(Date.UTC(chosen.getUTCFullYear(), chosen.getUTCMonth(), 1)) : weekStart(chosen);
  const end = month ? new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 1)) : plusDays(start, 7);
  const firstInstant = dayBoundary(start, timeZone);
  const lastInstant = dayBoundary(end, timeZone);
  const shifts = await db.rosterShift.findMany({
    where: {
      tenantId, employeeId: { in: [...byId.keys()] }, startAt: { lt: lastInstant }, endAt: { gt: firstInstant },
      ...(manage ? {} : { OR: [{ state: "PUBLISHED" }, { state: "CANCELLED", publishedAt: { not: null } }] }),
    },
    orderBy: [{ startAt: "asc" }, { id: "asc" }], take: 150,
  });
  const prev = month ? new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() - 1, 1)) : plusDays(start, -7);
  const base = `/w/${slug}/roster`;
  const view = month ? "month" : "week";
  const periodLink = (day: Date) => `${base}?view=${view}&at=${isoDate(day)}`;
  const drafts = shifts.filter((shift) => shift.state === "DRAFT" && shift.startAt >= firstInstant);

  return <div className="page-stack">
    <WorkforceHeader area="Workforce" title="Shift schedule" description="Plan shifts and review published schedules." />
    <section className="card" aria-label="Schedule controls">
      <form className="filter-bar">
        <Field label="Date"><input type="date" name="at" defaultValue={isoDate(start)} required /></Field>
        <Field label="View"><select name="view" defaultValue={view}><option value="week">Week</option><option value="month">Month</option></select></Field>
        <button className="button button-secondary">Show schedule</button>
        <Link className="button button-secondary" href={periodLink(prev)}>Previous</Link>
        <Link className="button button-secondary" href={periodLink(end)}>Next</Link>
      </form>
    </section>
    {manage && staff.length > 0 && <Panel title="Schedule a shift">
      <p className="muted">Enter local times in {timeZone}. An overnight shift ends on the next date.</p>
      <WorkforceForm action={createShift.bind(null, slug)} submit="Save draft shift">
        <div className="form-grid">
          <Field label="Employee"><StaffSelect staff={staff} /></Field>
          <Field label="Shift label"><input name="label" maxLength={100} required /></Field>
          <Field label="Starts at"><input type="datetime-local" name="startAt" required /></Field>
          <Field label="Ends at"><input type="datetime-local" name="endAt" required /></Field>
          <Field label="Location"><input name="location" list="roster-locations" maxLength={100} required /></Field>
          <Field label="Unpaid break, minutes"><input type="number" name="breakMinutes" min="0" max="720" defaultValue={0} required /></Field>
          <Field label="Notes"><textarea name="notes" rows={2} maxLength={1000} /></Field>
        </div>
        <datalist id="roster-locations">{locations.map((item) => <option key={item.id} value={item.name} />)}</datalist>
        <details><summary>Repeated times during a clock change</summary>
          <div className="form-grid">
            <Field label="Start occurrence"><select name="startAtOccurrence"><option value="earlier">Earlier</option><option value="later">Later</option></select></Field>
            <Field label="End occurrence"><select name="endAtOccurrence"><option value="earlier">Earlier</option><option value="later">Later</option></select></Field>
          </div>
        </details>
      </WorkforceForm>
    </Panel>}
    <section className="card" aria-labelledby="roster-schedule">
      <div className="section-heading">
        <div><h2 id="roster-schedule">{month ? "Monthly schedule" : "Weekly schedule"}</h2>
          <p>{displayDay(start)} – {displayDay(plusDays(end, -1))} · {timeZone}</p></div>
        {manage && !month && drafts.length > 0 && <WorkforceForm action={publishWeek.bind(null, slug)} submit={`Publish ${drafts.length} draft${drafts.length === 1 ? "" : "s"}`} compact>
          <input type="hidden" name="weekStart" value={isoDate(start)} />
        </WorkforceForm>}
      </div>
      {shifts.length ? <div className="table-wrap"><table className="data-table">
        <thead><tr><th scope="col">Shift</th><th scope="col">Employee</th><th scope="col">Time and location</th><th scope="col">Status</th>{manage && <th scope="col">Actions</th>}</tr></thead>
        <tbody>{shifts.map((shift) => <tr key={shift.id}>
          <td><strong>{shift.label}</strong><br /><small>{localDate(shift.startAt, shift.timeZone)}</small>
            {shift.notes && <p>{shift.notes}</p>}</td>
          <td>{personName(byId.get(shift.employeeId))}</td>
          <td>{displayShiftTime(shift.startAt, shift.timeZone)} – {displayShiftTime(shift.endAt, shift.timeZone)}<br />
            <small>{shift.location} · {shift.timeZone} · {displayMinutes(Math.floor((shift.endAt.getTime() - shift.startAt.getTime()) / 60_000) - shift.breakMinutes)} work</small></td>
          <td><Status state={shift.state} /></td>
          {manage && <td>{shift.state !== "CANCELLED" && <details><summary>Cancellation</summary>
            <WorkforceForm action={cancelShift.bind(null, slug, shift.id)} submit="Cancel shift" compact>
              <Field label="Reason"><input name="reason" maxLength={300} required={shift.state === "PUBLISHED"} /></Field>
            </WorkforceForm></details>}</td>}
        </tr>)}</tbody>
      </table></div> : <Empty>No shifts in your scope for this period.</Empty>}
    </section>
  </div>;
}
