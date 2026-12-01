import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { canManage, getModule } from "@/modules/workforce/common";
import { WorkforceForm } from "@/modules/workforce/form";
import { createRequestType, updateRequestRoute } from "@/modules/workforce/request-actions";
import { approvalLabel, approvalStages } from "@/modules/workforce/request-routing";
import { Empty, Field, Panel, WorkforceHeader } from "@/modules/workforce/view";

function ApprovalRouteField({ stages }: { stages: number }) {
  return <Field label="Approval route">
    <select name="approvalStages" defaultValue={stages} required>
      {[0, 1, 2].map((count) => <option key={count} value={count}>{approvalLabel(count)}</option>)}
    </select>
  </Field>;
}

export default async function RequestTypesPage({ params }: { params: Promise<{ workspaceSlug: string }> }) {
  const { workspaceSlug: slug } = await params;
  const context = await getModule(slug, "requests");
  if (!canManage(context, "requests")) notFound();
  const types = await db.requestType.findMany({ where: { tenantId: context.tenant.id }, orderBy: { name: "asc" } });
  return <div className="page-stack">
    <WorkforceHeader area="Employee services" title="Request types" description="Configure form guidance and choose how requests are reviewed before processing."
      links={[{ label: "Request Desk", href: `/w/${slug}/requests` }]} />
    <Panel title="Add request type">
      <WorkforceForm action={createRequestType.bind(null, slug)} submit="Save type">
        <div className="form-grid">
          <Field label="Name"><input name="name" maxLength={100} required /></Field>
          <Field label="Category"><select name="kind"><option value="GENERAL">General request</option><option value="HIRING">Hiring requisition</option></select></Field>
          <Field label="Form guidance"><textarea name="instructions" rows={3} maxLength={1000} /></Field>
          <ApprovalRouteField stages={1} />
        </div>
      </WorkforceForm>
    </Panel>
    <Panel title="Configured types">
      {types.length ? <ul className="activity-list">{types.map((item) => (
        <li key={item.id}>
          <div><strong>{item.name}</strong><br />
            <small>{item.kind === "HIRING" ? "Hiring" : "General"} · {approvalLabel(approvalStages(item))}</small></div>
          <details>
            <summary>Change approval route</summary>
            <WorkforceForm action={updateRequestRoute.bind(null, slug, item.id)} submit="Save approval route" compact>
              <ApprovalRouteField stages={approvalStages(item)} />
            </WorkforceForm>
          </details>
        </li>
      ))}</ul> : <Empty>No request types configured.</Empty>}
    </Panel>
  </div>;
}
