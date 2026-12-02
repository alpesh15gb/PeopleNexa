import { AutoRefresh } from "@/components/auto-refresh";
import { EmptyRow, ModuleCard, ModuleFeedback, ModuleHeader, type ModuleQuery, ModuleStatus } from "@/components/module-ui";
import { db } from "@/lib/db";
import { moduleEmployeeWhere } from "@/lib/module-access";
import { employeeDate, employeeStatus } from "@/lib/presentation";
import { queueReport, saveReport, updateSchedule } from "@/modules/services/report-actions";
import { servicePage } from "@/modules/services/shared";

export const metadata = { title: "Reports and Analytics" };

export default async function Reports({ params, searchParams }: { params: Promise<{ workspaceSlug: string }>; searchParams: ModuleQuery }) {
  const { workspaceSlug } = await params;
  const workspace = await servicePage(workspaceSlug, "reports");
  const owner = { tenantId: workspace.tenant.id, ownerId: workspace.user.id };
  const [departments, reports, jobs] = await Promise.all([
    db.employee.findMany({ where: moduleEmployeeWhere(workspace, "reports"), distinct: ["department"], orderBy: { department: "asc" }, select: { department: true } }),
    db.reportDefinition.findMany({ where: owner, orderBy: { createdAt: "desc" }, take: 50 }),
    db.exportJob.findMany({ where: owner, orderBy: { createdAt: "desc" }, include: { definition: { select: { title: true } } }, take: 30 }),
  ]);
  const base = `/w/${workspaceSlug}/reports`;
  return <div className="page-stack">
    <ModuleHeader title="Reports and Analytics" description="Build employee reports from your visible records and schedule CSV exports." />
    <ModuleFeedback query={searchParams} />
    <ModuleCard title="New report">
      <form action={saveReport.bind(null, workspaceSlug)}>
        <div className="form-grid">
          <label className="field">Report title<input name="title" required maxLength={100} /></label>
          <label className="field">Department<select name="department"><option value="">All visible departments</option>{departments.map(({ department }) => <option key={department}>{department}</option>)}</select></label>
          <label className="field">Employee status<select name="status"><option value="">All statuses</option><option value="ACTIVE">Active</option><option value="ON_LEAVE">On leave</option><option value="INACTIVE">Inactive</option></select></label>
        </div>
        <div className="form-actions"><button className="button button-primary">Save report</button></div>
      </form>
    </ModuleCard>
    <ModuleCard title="Saved reports">
      <div className="table-wrap"><table className="data-table"><thead><tr><th scope="col">Report</th><th scope="col">Filters</th><th scope="col">Schedule</th><th scope="col">Export</th></tr></thead><tbody>
        {reports.map((report) => <tr key={report.id}>
          <td><strong>{report.title}</strong></td>
          <td>{report.department || "All departments"} · {report.status ? employeeStatus(report.status) : "All statuses"}</td>
          <td><form className="module-inline" action={updateSchedule.bind(null, workspaceSlug)}>
            <input type="hidden" name="id" value={report.id} />
            <label className="field"><span className="sr-only">Schedule for {report.title}</span><select name="interval" defaultValue={report.intervalHours ?? 0}>
              <option value="0">Off</option><option value="24">Daily</option><option value="168">Weekly</option>
            </select></label><button className="button button-secondary">Save</button>
          </form>{report.nextRunAt && <small>Next run {employeeDate(report.nextRunAt)}</small>}</td>
          <td><form action={queueReport.bind(null, workspaceSlug)}><input type="hidden" name="id" value={report.id} /><button className="button button-primary">Export CSV</button></form></td>
        </tr>)}
        {!reports.length && <EmptyRow span={4} message="Save a report to create an export." />}
      </tbody></table></div>
    </ModuleCard>
    <ModuleCard title="Export history">
      <div className="table-wrap"><table className="data-table"><thead><tr><th scope="col">Report</th><th scope="col">Requested</th><th scope="col">Status</th><th scope="col">File</th></tr></thead><tbody>
        {jobs.map((job) => <tr key={job.id}><td>{job.definition.title}</td><td>{employeeDate(job.createdAt)}</td><td><ModuleStatus state={job.status} /></td><td>{job.status === "READY" && <a href={`${base}/export/${job.id}`}>Download CSV</a>}</td></tr>)}
        {!jobs.length && <EmptyRow span={4} message="Click Export CSV on a saved report and the file appears here." />}
      </tbody></table></div>
      <AutoRefresh active={jobs.some((job) => job.status === "QUEUED" || job.status === "RUNNING")} />
      <p className="muted">{jobs.some((job) => job.status === "QUEUED" || job.status === "RUNNING")
        ? "Preparing your export… this page updates by itself when the file is ready."
        : "Exports usually take a few seconds. Scheduled reports are produced automatically."}</p>
    </ModuleCard>
  </div>;
}
