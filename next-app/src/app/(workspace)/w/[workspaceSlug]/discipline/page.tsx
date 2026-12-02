import { ModuleCard, ModuleFeedback, ModuleHeader, ModuleStatus, type ModuleQuery } from "@/components/module-ui";
import { can, hasTenantGrant } from "@/lib/access";
import { db } from "@/lib/db";
import { createCase, updateCase } from "@/modules/services/case-actions";
import { servicePage } from "@/modules/services/shared";

export const metadata = { title: "Discipline" };

export default async function Discipline({ params, searchParams }: { params: Promise<{ workspaceSlug: string }>; searchParams: ModuleQuery }) {
  const { workspaceSlug } = await params;
  const workspace = await servicePage(workspaceSlug, "discipline");
  const tenantId = workspace.tenant.id;
  const manage = hasTenantGrant(workspace, "discipline", "manage");
  const review = can(workspace, "discipline", "approve");
  const employeeId = workspace.membership.employeeId;
  const [privateCases, ownCases, employees, reviewers] = await Promise.all([
    manage || review ? db.disciplineCase.findMany({ where: { tenantId, ...(!manage ? { investigatorId: workspace.user.id } : {}) }, orderBy: { createdAt: "desc" }, take: 40 }) : [],
    employeeId ? db.disciplineCase.findMany({
      where: { tenantId, employeeId, state: { in: ["ACTION_ISSUED", "ACKNOWLEDGED", "APPEALED", "CLOSED"] } },
      select: { id: true, title: true, decision: true, state: true, version: true, appeal: true }, take: 40,
    }) : [],
    manage ? db.employee.findMany({ where: { tenantId }, select: { id: true, firstName: true, lastName: true }, orderBy: { lastName: "asc" }, take: 500 }) : [],
    manage ? db.membership.findMany({ where: { tenantId, role: { grants: { some: { resource: "discipline", action: "approve" } } } }, select: { user: { select: { id: true, name: true } } } }) : [],
  ]);
  const privateById = new Map(privateCases.map((record) => [record.id, record]));
  const cases = [...privateCases, ...ownCases.filter((own) => !privateCases.some((item) => item.id === own.id))];
  return <div className="page-stack">
    <ModuleHeader title="Discipline" description={manage || review ? "Manage restricted investigations, employee actions, and appeals." : "Any formal HR case about you appears here, where you can read it, acknowledge it, or appeal."} />
    <ModuleFeedback query={searchParams} />
    {manage && <ModuleCard title="Open case">
      <form action={createCase.bind(null, workspaceSlug)}>
        <div className="form-grid">
          <label className="field">Case title<input name="title" required maxLength={140} /></label>
          <label className="field">Employee<select name="employee" required><option value="">Select employee</option>{employees.map((p) => <option key={p.id} value={p.id}>{p.firstName} {p.lastName}</option>)}</select></label>
          <label className="field">Investigator<select name="investigator" required><option value="">Select investigator</option>{reviewers.map(({ user }) => <option key={user.id} value={user.id}>{user.name}</option>)}</select></label>
          <label className="field">Intake notes<textarea name="intake" rows={3} required maxLength={5000} /></label>
        </div>
        <div className="form-actions"><button className="button button-primary">Open case</button></div>
      </form>
    </ModuleCard>}
    {!cases.length && <p className="card empty-state">No cases in your current access scope.</p>}
    {cases.map((item) => {
      const own = ownCases.some((record) => record.id === item.id);
      const privateRecord = privateById.get(item.id);
      const commands = [
        ...(manage && item.state === "OPEN" ? [{ key: "start", label: "Start investigation" }] : []),
        ...(privateRecord && (manage || privateRecord.investigatorId === workspace.user.id) && item.state === "INVESTIGATING" ? [{ key: "findings", label: "Record findings", note: "Investigation findings" }] : []),
        ...(manage && ["INVESTIGATED", "APPEALED"].includes(item.state) ? [{ key: "issue", label: "Issue decision", note: "Decision" }] : []),
        ...(manage && ["ACKNOWLEDGED", "APPEALED"].includes(item.state) ? [{ key: "close", label: "Close case" }] : []),
        ...(own && item.state === "ACTION_ISSUED" ? [{ key: "acknowledge", label: "Acknowledge" }, { key: "appeal", label: "Submit appeal", note: "Appeal reason" }] : []),
      ];
      return <ModuleCard key={item.id} title={item.title}>
        <ModuleStatus state={item.state} />
        {privateRecord && <p className="module-note">{privateRecord.intake}</p>}
        {privateRecord?.findings && <p className="module-note"><strong>Findings</strong> {privateRecord.findings}</p>}
        {item.decision && <p className="module-note"><strong>Decision</strong> {item.decision}</p>}
        {item.appeal && <p className="module-note"><strong>Appeal</strong> {item.appeal}</p>}
        {commands.map((command) => <form key={command.key} className="module-form" action={updateCase.bind(null, workspaceSlug)}>
          <input type="hidden" name="id" value={item.id} /><input type="hidden" name="version" value={item.version} />
          {"note" in command && command.note && <label className="field">{command.note}<textarea name="notes" required maxLength={5000} rows={3} /></label>}
          <div><button className="button button-secondary" name="command" value={command.key}>{command.label}</button></div>
        </form>)}
      </ModuleCard>;
    })}
  </div>;
}
