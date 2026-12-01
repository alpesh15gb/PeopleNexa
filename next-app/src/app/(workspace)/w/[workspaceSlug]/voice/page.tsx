import { ModuleCard, ModuleFeedback, ModuleHeader, ModuleStatus, type ModuleQuery } from "@/components/module-ui";
import { hasTenantGrant } from "@/lib/access";
import { db } from "@/lib/db";
import { createFeedback, updateFeedback } from "@/modules/services/case-actions";
import { servicePage } from "@/modules/services/shared";

export const metadata = { title: "Employee Voice" };

export default async function Voice({ params, searchParams }: { params: Promise<{ workspaceSlug: string }>; searchParams: ModuleQuery }) {
  const { workspaceSlug } = await params;
  const workspace = await servicePage(workspaceSlug, "voice");
  const manage = hasTenantGrant(workspace, "voice", "manage");
  const records = await db.feedbackSubmission.findMany({
    where: { tenantId: workspace.tenant.id, ...(manage ? { OR: [{ authorId: workspace.user.id }, { state: { not: "DRAFT" } }] } : { authorId: workspace.user.id }) },
    orderBy: { createdAt: "desc" },
    take: 40,
  });
  return <div className="page-stack">
    <ModuleHeader title="Employee Voice" description="Share workplace feedback with the confidential review team." />
    <ModuleFeedback query={searchParams} />
    <ModuleCard title="New feedback">
      <form action={createFeedback.bind(null, workspaceSlug)}>
        <div className="form-grid">
          <label className="field">Subject<input name="subject" maxLength={100} required /></label>
          <label className="field">Details<textarea name="details" rows={4} maxLength={5000} required /></label>
        </div>
        <div className="form-actions">
          <label><input name="anonymous" type="checkbox" /> Submit anonymously</label>
          <button className="button button-secondary" name="command" value="draft">Save draft</button>
          <button className="button button-primary" name="command" value="submit">Submit feedback</button>
        </div>
        <p className="muted">Anonymous feedback can be submitted directly and will be visible only to reviewers.</p>
      </form>
    </ModuleCard>
    {records.length === 0 && <p className="card empty-state">No feedback records yet.</p>}
    {records.map((record) => <ModuleCard key={record.id} title={record.subject}>
      <div className="module-inline"><ModuleStatus state={record.state} /><span>{record.anonymous ? "Anonymous" : record.authorId === workspace.user.id ? "My feedback" : "Employee feedback"}</span></div>
      {record.state === "DRAFT" ? <form action={updateFeedback.bind(null, workspaceSlug)} className="module-form">
        <input type="hidden" name="id" value={record.id} /><input type="hidden" name="version" value={record.version} />
        <label className="field">Subject<input name="subject" defaultValue={record.subject} maxLength={100} required /></label>
        <label className="field">Details<textarea name="details" defaultValue={record.body} rows={3} maxLength={5000} required /></label>
        <div><button className="button button-primary" name="command" value="submit">Submit draft</button></div>
      </form> : <p className="module-note">{record.body}</p>}
      {manage && ["SUBMITTED", "IN_REVIEW"].includes(record.state) && <form action={updateFeedback.bind(null, workspaceSlug)} className="form-actions">
        <input type="hidden" name="id" value={record.id} /><input type="hidden" name="version" value={record.version} />
        <button className="button button-secondary" name="command" value={record.state === "SUBMITTED" ? "review" : "resolve"}>{record.state === "SUBMITTED" ? "Start review" : "Resolve"}</button>
      </form>}
    </ModuleCard>)}
  </div>;
}
