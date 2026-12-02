import { ModuleCard, ModuleFeedback, ModuleHeader, ModuleStatus, type ModuleQuery } from "@/components/module-ui";
import { hasTenantGrant } from "@/lib/access";
import { db } from "@/lib/db";
import { decideAppRecord, publishApp, saveAppDefinition, saveAppRecord } from "@/modules/services/app-actions";
import { appFields, appTitle, recordValues, type AppField } from "@/modules/services/app-fields";
import { servicePage } from "@/modules/services/shared";

export const metadata = { title: "App Builder" };

function EntryFields({ fields, values = [] }: { fields: AppField[]; values?: string[] }) {
  return <div className="form-grid">{fields.map((field, index) => <label className="field" key={index}>
    {field.label}{field.required ? " *" : ""}
    {field.type === "boolean" ? <select defaultValue={values[index] ?? ""} name={`field-${index}`}><option value="">Choose an answer</option><option value="yes">Yes</option><option value="no">No</option></select>
      : <input type={field.type} name={`field-${index}`} defaultValue={values[index] ?? ""} maxLength={1500} step={field.type === "number" ? "any" : undefined} />}
  </label>)}</div>;
}

export default async function Apps({ params, searchParams }: { params: Promise<{ workspaceSlug: string }>; searchParams: ModuleQuery }) {
  const { workspaceSlug } = await params;
  const workspace = await servicePage(workspaceSlug, "apps");
  const tenantId = workspace.tenant.id;
  const manage = hasTenantGrant(workspace, "apps", "manage");
  const [definitions, records] = await Promise.all([
    db.appDefinition.findMany({ where: { tenantId, ...(!manage ? { publishedRevision: { gt: 0 } } : {}) }, include: { versions: { orderBy: { revision: "desc" }, take: 1 } }, orderBy: { title: "asc" }, take: 40 }),
    db.appRecord.findMany({
      where: { tenantId, ...(manage ? { OR: [{ ownerId: workspace.user.id }, { state: { not: "DRAFT" } }] } : { ownerId: workspace.user.id }) },
      include: { schemaVersion: { include: { definition: { select: { title: true } } } } },
      orderBy: { createdAt: "desc" }, take: 50,
    }),
  ]);
  return <div className="page-stack">
    <ModuleHeader title={manage ? "App Builder" : "Forms"} description={manage ? "Publish workspace forms, collect submissions, and route approvals." : "Fill in company forms and follow the status of what you submitted."} />
    <ModuleFeedback query={searchParams} />
    {manage && <ModuleCard title="Design an app">
      <form action={saveAppDefinition.bind(null, workspaceSlug)}>
        <div className="form-grid">
          <label className="field">App title<input name="title" required maxLength={100} /></label>
          <label className="field">Approval steps<select name="steps" defaultValue={1}><option>1</option><option>2</option><option>3</option></select></label>
          <label className="field">Fields<textarea name="fields" placeholder="Description | text | required" required rows={4} maxLength={1800} /></label>
        </div>
        <p className="muted">One field per line. Supported types are text, number, date, and boolean.</p>
        <div className="form-actions"><button className="button button-primary">Save app draft</button></div>
      </form>
    </ModuleCard>}
    {definitions.map((item) => <ModuleCard key={item.id} title={!manage && item.versions[0] ? appTitle(item.versions[0].fields, item.title) : item.title}>
      <p><ModuleStatus state={item.publishedRevision ? "LIVE" : "DRAFT"} /> {item.publishedRevision > 0 && <small> Version {item.publishedRevision}</small>}</p>
      {manage && <details className="module-detail"><summary>Draft and publishing</summary>
        <form className="module-form" action={saveAppDefinition.bind(null, workspaceSlug)}>
          <input type="hidden" name="id" value={item.id} /><input type="hidden" name="version" value={item.version} />
          <div className="form-grid">
            <label className="field">App title<input name="title" defaultValue={item.title} maxLength={100} required /></label>
            <label className="field">Approval steps<select name="steps" defaultValue={item.approvalSteps}><option>1</option><option>2</option><option>3</option></select></label>
            <label className="field">Draft fields<textarea name="fields" defaultValue={appFields(item.draftFields).map((field) => `${field.label} | ${field.type} | ${field.required ? "required" : "optional"}`).join("\n")} rows={4} maxLength={1800} required /></label>
          </div>
          <div><button className="button button-secondary">Save draft changes</button></div>
        </form>
        <form className="form-actions" action={publishApp.bind(null, workspaceSlug)}>
          <input type="hidden" name="id" value={item.id} /><input type="hidden" name="version" value={item.version} />
          <button className="button button-primary">Publish new version</button>
        </form>
      </details>}
      {item.versions[0] && <details className="module-detail"><summary>Open form</summary>
        <form className="module-form" action={saveAppRecord.bind(null, workspaceSlug)}>
          <input type="hidden" name="schema" value={item.versions[0].id} />
          <EntryFields fields={appFields(item.versions[0].fields)} />
          <div className="module-inline"><button className="button button-secondary" name="command" value="draft">Save record draft</button><button className="button button-primary" name="command" value="submit">Submit for approval</button></div>
        </form>
      </details>}
    </ModuleCard>)}
    {!definitions.length && <p className="card empty-state">No apps are available yet.</p>}
    <ModuleCard title={manage ? "Submissions" : "My records"}>
      {!records.length && <p className="muted">No app records yet.</p>}
      {records.map((record) => {
        const fields = appFields(record.schemaVersion.fields);
        const values = recordValues(record.values);
        return <details key={record.id} className="module-detail">
          <summary>{appTitle(record.schemaVersion.fields, record.schemaVersion.definition.title)} · v{record.schemaVersion.revision} <ModuleStatus state={record.state} /></summary>
          {record.state === "DRAFT" ? <form className="module-form" action={saveAppRecord.bind(null, workspaceSlug)}>
            <input type="hidden" name="id" value={record.id} /><input type="hidden" name="version" value={record.version} /><input type="hidden" name="schema" value={record.schemaVersionId} />
            <EntryFields fields={fields} values={values} />
            <div className="module-inline"><button className="button button-secondary" name="command" value="draft">Save changes</button><button className="button button-primary" name="command" value="submit">Submit for approval</button></div>
          </form> : <dl className="details-grid">{fields.map((field, index) => <div key={index}><dt>{field.label}</dt><dd>{values[index] || "—"}</dd></div>)}</dl>}
          {record.state === "PENDING" && <p>Approval progress {record.approvedSteps}/{record.schemaVersion.approvalSteps}</p>}
          {manage && record.state === "PENDING" && <form className="form-actions" action={decideAppRecord.bind(null, workspaceSlug)}>
            <input type="hidden" name="id" value={record.id} /><input type="hidden" name="version" value={record.version} />
            <button className="button button-primary" name="command" value="approve">Approve this step</button><button className="button button-secondary" name="command" value="reject">Reject</button>
          </form>}
        </details>;
      })}
    </ModuleCard>
  </div>;
}
