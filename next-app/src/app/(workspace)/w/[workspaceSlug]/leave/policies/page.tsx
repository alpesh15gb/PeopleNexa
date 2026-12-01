import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { canManage, displayDay, getModule, personName, readStaff } from "@/modules/workforce/common";
import { WorkforceForm } from "@/modules/workforce/form";
import { addHoliday, createLeaveType, setEntitlement } from "@/modules/workforce/leave-actions";
import { Empty, Field, Panel, StaffSelect, WorkforceHeader } from "@/modules/workforce/view";

export default async function LeavePoliciesPage({ params }: { params: Promise<{ workspaceSlug: string }> }) {
  const { workspaceSlug: slug } = await params;
  const context = await getModule(slug, "leave");
  if (!canManage(context, "leave")) notFound();
  const tenantId = context.tenant.id;
  const year = new Date().getUTCFullYear();
  const [types, holidays, staff, allowances] = await Promise.all([
    db.leaveType.findMany({ where: { tenantId }, orderBy: { name: "asc" } }),
    db.workforceHoliday.findMany({ where: { tenantId }, orderBy: { date: "asc" }, take: 100 }),
    readStaff(context, "leave"),
    db.leaveEntitlement.findMany({ where: { tenantId, year }, include: { type: { select: { name: true } } }, take: 100 }),
  ]);
  const staffById = new Map(staff.map((person) => [person.id, person]));
  return <div className="page-stack">
    <WorkforceHeader area="Time off" title="Leave policies" description="Configure annual allowances and dates excluded from working days."
      links={[{ label: "Leave requests", href: `/w/${slug}/leave` }]} />
    <Panel title="Leave types">
      <WorkforceForm action={createLeaveType.bind(null, slug)} submit="Add leave type">
        <div className="form-grid">
          <Field label="Name"><input name="name" maxLength={80} required /></Field>
          <Field label="Standard annual working days"><input name="days" type="number" min="0" max="366" required /></Field>
          <Field label="Allow half-days"><input name="allowHalfDays" type="checkbox" defaultChecked /></Field>
        </div>
      </WorkforceForm>
      {types.length ? <ul className="activity-list">{types.map((type) => <li key={type.id}><strong>{type.name}</strong><small>{type.annualMinutes / 480} days per year{type.allowHalfDays ? " · Half-days allowed" : ""}</small></li>)}</ul> : <Empty>No leave types yet.</Empty>}
    </Panel>
    {types.length > 0 && staff.length > 0 && <Panel title="Employee allowances">
      <WorkforceForm action={setEntitlement.bind(null, slug)} submit="Save allowance">
        <div className="form-grid">
          <Field label="Employee"><StaffSelect staff={staff} /></Field>
          <Field label="Leave type"><select name="typeId" required defaultValue=""><option value="" disabled>Choose a leave type</option>{types.map((type) => <option key={type.id} value={type.id}>{type.name}</option>)}</select></Field>
          <Field label="Year"><input name="year" type="number" min="2000" max="2100" defaultValue={year} required /></Field>
          <Field label="Working days"><input name="days" type="number" min="0" max="366" required /></Field>
        </div>
      </WorkforceForm>
      {allowances.length > 0 && <ul className="activity-list">{allowances.map((entry) => <li key={entry.id}>
        <strong>{personName(staffById.get(entry.employeeId))}</strong><small>{entry.type.name} · {entry.annualMinutes / 480} days · {entry.year}</small>
      </li>)}</ul>}
    </Panel>}
    <Panel title="Holidays">
      <WorkforceForm action={addHoliday.bind(null, slug)} submit="Add holiday">
        <div className="form-grid"><Field label="Holiday name"><input name="name" maxLength={100} required /></Field><Field label="Date"><input name="date" type="date" required /></Field></div>
      </WorkforceForm>
      {holidays.length ? <ul className="activity-list">{holidays.map((holiday) => <li key={holiday.id}><strong>{holiday.name}</strong><small>{displayDay(holiday.date)}</small></li>)}</ul> : <Empty>No holidays configured.</Empty>}
    </Panel>
  </div>;
}
