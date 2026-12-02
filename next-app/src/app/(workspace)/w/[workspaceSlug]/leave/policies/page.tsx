import Link from "next/link";
import { notFound } from "next/navigation";
import type { ModuleQuery } from "@/components/module-ui";
import { db } from "@/lib/db";
import { canManage, displayDay, getModule, personName, readStaff } from "@/modules/workforce/common";
import { WorkforceForm } from "@/modules/workforce/form";
import { addHoliday, createLeaveType, setEntitlement } from "@/modules/workforce/leave-actions";
import { Empty, Field, Panel, StaffSelect, WorkforceHeader } from "@/modules/workforce/view";

export default async function LeavePoliciesPage({ params, searchParams }: { params: Promise<{ workspaceSlug: string }>; searchParams: ModuleQuery }) {
  const [{ workspaceSlug: slug }, query] = await Promise.all([params, searchParams]);
  const context = await getModule(slug, "leave");
  if (!canManage(context, "leave")) notFound();
  const tenantId = context.tenant.id;
  const view = query.view === "allowances" || query.view === "holidays" ? query.view : "types";
  const requestedYear = typeof query.year === "string" && /^\d{4}$/.test(query.year) ? Number(query.year) : 0;
  const year = requestedYear >= 2000 && requestedYear <= 2100 ? requestedYear : new Date().getUTCFullYear();
  const path = `/w/${slug}/leave/policies`;
  const pageSize = 30;
  const [types, holidays, staff, allowanceCount] = await Promise.all([
    view !== "holidays" ? db.leaveType.findMany({ where: { tenantId }, orderBy: { name: "asc" } }) : [],
    view === "holidays" ? db.workforceHoliday.findMany({
      where: { tenantId, date: { gte: new Date(Date.UTC(year, 0, 1)), lt: new Date(Date.UTC(year + 1, 0, 1)) } },
      orderBy: { date: "asc" },
    }) : [],
    view === "allowances" ? readStaff(context, "leave") : [],
    view === "allowances" ? db.leaveEntitlement.count({ where: { tenantId, year } }) : 0,
  ]);
  const pages = Math.max(1, Math.ceil(allowanceCount / pageSize));
  const requestedPage = typeof query.page === "string" && /^\d{1,8}$/.test(query.page) ? Number(query.page) : 1;
  const page = Math.min(pages, Math.max(1, requestedPage));
  const allowances = allowanceCount ? await db.leaveEntitlement.findMany({
    where: { tenantId, year }, include: { type: { select: { name: true } } },
    orderBy: [{ employeeId: "asc" }, { typeId: "asc" }], skip: (page - 1) * pageSize, take: pageSize,
  }) : [];
  const staffById = new Map(staff.map((person) => [person.id, person]));
  return <div className="page-stack">
    <WorkforceHeader area="Time off" title="Leave policies" description="Configure annual allowances and dates excluded from working days."
      links={[{ label: "Leave requests", href: `/w/${slug}/leave` }]} />
    <nav className="card profile-tabs" aria-label="Leave settings">
      <Link href={path} aria-current={view === "types" ? "page" : undefined}>Leave types</Link>
      <Link href={`${path}?view=allowances`} aria-current={view === "allowances" ? "page" : undefined}>Employee allowances</Link>
      <Link href={`${path}?view=holidays`} aria-current={view === "holidays" ? "page" : undefined}>Holidays</Link>
    </nav>
    {view !== "types" && <form className="card filter-bar" action={path}>
      <input type="hidden" name="view" value={view} />
      <Field label="Show year"><input name="year" type="number" min="2000" max="2100" defaultValue={year} required /></Field>
      <button type="submit" className="button button-secondary">Show year</button>
    </form>}
    {view === "types" && <Panel title="Leave types">
      <WorkforceForm action={createLeaveType.bind(null, slug)} submit="Add leave type">
        <div className="form-grid">
          <Field label="Name"><input name="name" maxLength={80} required /></Field>
          <Field label="Standard annual working days"><input name="days" type="number" min="0" max="366" required /></Field>
          <Field label="Allow half-days"><input name="allowHalfDays" type="checkbox" defaultChecked /></Field>
        </div>
      </WorkforceForm>
      {types.length ? <ul className="activity-list">{types.map((type) => <li key={type.id}><strong>{type.name}</strong><small>{type.annualMinutes / 480} days per year{type.allowHalfDays ? " · Half-days allowed" : ""}</small></li>)}</ul> : <Empty>No leave types yet.</Empty>}
    </Panel>}
    {view === "allowances" && <Panel title="Employee allowances">
      {!types.length ? <Empty><Link href={path}>Add a leave type</Link> before assigning allowances.</Empty> :
        !staff.length ? <Empty>Add an employee before assigning allowances.</Empty> :
      <WorkforceForm action={setEntitlement.bind(null, slug)} submit="Save allowance">
        <div className="form-grid">
          <Field label="Employee"><StaffSelect staff={staff} /></Field>
          <Field label="Leave type"><select name="typeId" required defaultValue=""><option value="" disabled>Choose a leave type</option>{types.map((type) => <option key={type.id} value={type.id}>{type.name}</option>)}</select></Field>
          <Field label="Year"><input name="year" type="number" min="2000" max="2100" defaultValue={year} required /></Field>
          <Field label="Working days"><input name="days" type="number" min="0" max="366" required /></Field>
        </div>
      </WorkforceForm>}
      {types.length > 0 && staff.length > 0 && allowances.length === 0 && <Empty>No employee allowances are assigned for {year}.</Empty>}
      {allowances.length > 0 && <ul className="activity-list">{allowances.map((entry) => <li key={entry.id}>
        <strong>{personName(staffById.get(entry.employeeId))}</strong><small>{entry.type.name} · {entry.annualMinutes / 480} days · {entry.year}</small>
      </li>)}</ul>}
      {pages > 1 && <nav className="table-footer" aria-label="Allowance pages">
        <p>{allowanceCount} allowances · Page {page} of {pages}</p>
        <div className="header-actions">
          {page > 1 && <Link className="button button-secondary" href={`${path}?view=allowances&year=${year}&page=${page - 1}`}>Previous</Link>}
          {page < pages && <Link className="button button-secondary" href={`${path}?view=allowances&year=${year}&page=${page + 1}`}>Next</Link>}
        </div>
      </nav>}
    </Panel>}
    {view === "holidays" && <Panel title="Holidays">
      <p>New leave requests exclude these dates from their working days.</p>
      <WorkforceForm action={addHoliday.bind(null, slug)} submit="Add holiday">
        <div className="form-grid"><Field label="Holiday name"><input name="name" maxLength={100} required /></Field><Field label="Date"><input name="date" type="date" required /></Field></div>
      </WorkforceForm>
      {holidays.length ? <ul className="activity-list">{holidays.map((holiday) => <li key={holiday.id}><strong>{holiday.name}</strong><small>{displayDay(holiday.date)}</small></li>)}</ul> : <Empty>No holidays configured for {year}.</Empty>}
    </Panel>}
  </div>;
}
