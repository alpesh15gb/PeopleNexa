import Link from "next/link";
import { ReportTemplate } from "@prisma/client";
import { EmptyRow, ModuleCard, ModuleFeedback, ModuleHeader, type ModuleQuery, ModuleStatus } from "@/components/module-ui";
import { db } from "@/lib/db";
import { employeeStatus } from "@/lib/presentation";
import { queueReport, saveReport, updateSchedule } from "@/modules/services/report-actions";
import {
  employeeStatuses, readReportFilters, reportCatalog, reportDay, reportFailureLabels, reportFilterEntries, ReportInputError,
  reportTemplates, type ReportFilters,
} from "@/modules/services/report-catalog";
import { canReadReport, readReportRows, reportEmployeeScope, ReportLimitError } from "@/modules/services/report-data";
import { isReportExportExpired, reportWorkerId, reportWorkerStatus } from "@/modules/services/report-engine";
import { servicePage } from "@/modules/services/shared";
import { ReportRunRefresh } from "./report-run-refresh";
import styles from "./reports.module.css";

export const metadata = { title: "Reports and Analytics" };
const PREVIEW_SIZE = 12;

function reportPreviewUrl(base: string, filters: ReportFilters) {
  const query = new URLSearchParams(reportFilterEntries(filters).filter(([, value]) => value));
  query.set("preview", "1");
  return `${base}?${query.toString()}#report-preview`;
}

function ScheduleChoices() {
  return <><option value="0">Off</option><option value="24">Daily</option><option value="168">Weekly</option></>;
}

function filtersLabel(filters: ReportFilters) {
  const dateLabel = reportCatalog[filters.template].dateLabel;
  const dates = filters.fromDate || filters.toDate ? `${dateLabel} ${reportDay(filters.fromDate) || "Any"} to ${reportDay(filters.toDate) || "any"}` : null;
  return [filters.department, filters.location, filters.status && employeeStatus(filters.status), dates].filter(Boolean).join(" · ") || "All visible records";
}

export default async function Reports({ params, searchParams }: { params: Promise<{ workspaceSlug: string }>; searchParams: ModuleQuery }) {
  const [{ workspaceSlug }, query] = await Promise.all([params, searchParams]);
  const workspace = await servicePage(workspaceSlug, "reports");
  const available = reportTemplates.filter((template) => canReadReport(workspace, template));
  const owner = { tenantId: workspace.tenant.id, ownerId: workspace.user.id };
  const base = `/w/${workspace.tenant.slug}/reports`;
  let filters = readReportFilters({ template: ReportTemplate.EMPLOYEE_ROSTER });
  let issue = "";
  try {
    const selected = readReportFilters(query);
    if (!available.includes(selected.template)) throw new ReportInputError("The selected report is unavailable.");
    filters = selected;
  } catch (error) {
    if (!(error instanceof ReportInputError)) throw error;
    issue = error.message;
  }
  const catalog = reportCatalog[filters.template];
  const scope = reportEmployeeScope(workspace, filters.template);
  const showingPreview = query.preview === "1" && !issue;
  const [departments, locations, savedReports, jobs, settings, heartbeat, preview] = await Promise.all([
    db.employee.findMany({ where: scope, distinct: ["department"], orderBy: { department: "asc" }, select: { department: true } }),
    db.employee.findMany({ where: scope, distinct: ["location"], orderBy: { location: "asc" }, select: { location: true } }),
    db.reportDefinition.findMany({ where: owner, orderBy: { createdAt: "desc" }, take: 50 }),
    db.exportJob.findMany({
      where: { ...owner, definition: { ownerId: workspace.user.id } }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 30,
      select: { id: true, status: true, createdAt: true, completedAt: true, failureReason: true,
        definition: { select: { title: true, template: true } } },
    }),
    db.organizationSettings.findUnique({ where: { tenantId: workspace.tenant.id }, select: { timeZone: true } }),
    db.reportWorkerHeartbeat.findUnique({ where: { id: reportWorkerId }, select: { healthy: true, checkedAt: true } }),
    showingPreview ? readReportRows(db, workspace, filters, PREVIEW_SIZE + 1).catch((error: unknown) => {
      if (error instanceof ReportLimitError) return null;
      throw error;
    }) : [],
  ]);
  const time = new Intl.DateTimeFormat("en-IN", {
    dateStyle: "medium", timeStyle: "short", timeZone: settings?.timeZone ?? "UTC",
  });
  const checkedAt = Date.now();
  const active = jobs.some(({ status }) => status === "QUEUED" || status === "RUNNING");

  return <div className="page-stack">
    <ModuleHeader title="Reports and Analytics" description="Choose a template, preview your results, and run or schedule a CSV export." />
    <ModuleFeedback query={searchParams} />
    {issue && <p className="form-error" role="alert">{issue}</p>}
    <ModuleCard title="Choose a template">
      <nav aria-label="Report templates" className={styles.templates}>
        {available.map((template) => <Link key={template} href={`${base}?template=${template}`}
          aria-current={filters.template === template ? "page" : undefined} className={styles.template}>
          <strong>{reportCatalog[template].title}</strong>
          <span>{reportCatalog[template].description}</span>
        </Link>)}
      </nav>
    </ModuleCard>
    <ModuleCard title="Filters">
      <form method="get" action={`${base}#report-preview`}>
        <input type="hidden" name="template" value={filters.template} />
        <div className="form-grid">
          <div className="field"><label htmlFor="report-department">Department</label><select id="report-department" name="department" defaultValue={filters.department ?? ""}>
            <option value="">All visible departments</option>
            {departments.filter(({ department }) => department).map(({ department }) => <option key={department}>{department}</option>)}
          </select></div>
          <div className="field"><label htmlFor="report-location">Location</label><select id="report-location" name="location" defaultValue={filters.location ?? ""}>
            <option value="">All visible locations</option>
            {locations.filter(({ location }) => location).map(({ location }) => <option key={location}>{location}</option>)}
          </select></div>
          <div className="field"><label htmlFor="report-employee-status">Employee status</label><select id="report-employee-status" name="status" defaultValue={filters.status ?? ""}>
            <option value="">All statuses</option>
            {employeeStatuses.map((status) => <option key={status} value={status}>{employeeStatus(status)}</option>)}
          </select></div>
        </div>
        <fieldset className={styles.dates}>
          <legend>{catalog.dateLabel}</legend>
          <div className="form-grid">
            <label className="field">From<input type="date" name="fromDate" defaultValue={reportDay(filters.fromDate)} /></label>
            <label className="field">Through<input type="date" name="toDate" defaultValue={reportDay(filters.toDate)} /></label>
          </div>
        </fieldset>
        <div className="form-actions">
          <Link className="button button-secondary" href={`${base}?template=${filters.template}`}>Clear filters</Link>
          <button className="button button-primary" name="preview" value="1">Preview report</button>
        </div>
      </form>
    </ModuleCard>
    {showingPreview && <section id="report-preview" className="card form-section" aria-labelledby="report-preview-title">
      <h2 id="report-preview-title">Preview</h2>
      {preview === null ? <p className="form-error" role="alert">{reportFailureLabels.ROW_LIMIT}</p> : <>
        <p className="muted">{preview.length > PREVIEW_SIZE ? `Showing the first ${PREVIEW_SIZE} matching rows.` :
          `${preview.length} matching ${preview.length === 1 ? "row" : "rows"}.`}</p>
        <div className="table-wrap" role="region" aria-label={`${catalog.title} preview table`} tabIndex={0}><table className="data-table">
          <caption className="sr-only">{catalog.title} preview</caption>
          <thead><tr>{catalog.columns.map((name) => <th key={name} scope="col">{name}</th>)}</tr></thead>
          <tbody>
            {preview.slice(0, PREVIEW_SIZE).map(({ id, values }) => <tr key={id}>
              {values.map((value, index) => <td key={catalog.columns[index]}>{value || "—"}</td>)}
            </tr>)}
            {!preview.length && <EmptyRow span={catalog.columns.length} message="No rows match these filters." />}
          </tbody>
        </table></div>
        <form action={saveReport.bind(null, workspaceSlug)} className={styles.runForm}>
          {reportFilterEntries(filters).map(([name, value]) => <input key={name} name={name} type="hidden" value={value} />)}
          <div className="form-grid">
            <label className="field">Report name<input name="title" maxLength={100} defaultValue={catalog.title} /></label>
            <div className="field"><label htmlFor="report-repeat">Repeat export</label><select id="report-repeat" name="interval" defaultValue="0"><ScheduleChoices /></select></div>
          </div>
          <div className="form-actions">
            <button className="button button-secondary" name="intent" value="save">Save report</button>
            <button className="button button-primary" name="intent" value="run">Save and run CSV</button>
          </div>
        </form>
      </>}
    </section>}
    <ModuleCard title="Saved reports">
      <div className="header-actions" role="region" aria-label="Schedule status">
        <span>Scheduled exports <ModuleStatus state={reportWorkerStatus(heartbeat, checkedAt)} /></span>
        {heartbeat && <small>Last checked {time.format(heartbeat.checkedAt)}</small>}
      </div>
      <div className="table-wrap"><table className={`data-table ${styles.stacked}`} role="table"><thead role="rowgroup"><tr role="row">
        <th scope="col">Report</th><th scope="col">Filters</th><th scope="col">Schedule</th><th scope="col">Export</th>
      </tr></thead><tbody role="rowgroup">
        {savedReports.map((report) => {
          const allowed = available.includes(report.template);
          return <tr key={report.id} role="row">
            <td role="cell"><strong>{report.title}</strong><small className="cell-meta">{reportCatalog[report.template].title}</small></td>
            <td role="cell" data-label="Filters">{filtersLabel(report)}</td>
            <td role="cell" data-label="Schedule">{allowed ? <>
              <form className="module-inline" action={updateSchedule.bind(null, workspaceSlug)}>
                <input type="hidden" name="id" value={report.id} />
                <div className="field"><label className="sr-only" htmlFor={`schedule-${report.id}`}>Schedule for {report.title}</label>
                  <select id={`schedule-${report.id}`} name="interval" defaultValue={report.intervalHours ?? 0}><ScheduleChoices /></select>
                </div><button className="button button-secondary" aria-label={`Save schedule for ${report.title}`}>Save</button>
              </form>{report.nextRunAt && <small>Next run {time.format(report.nextRunAt)}</small>}
            </> : <span className="muted">Access changed</span>}</td>
            <td role="cell">{allowed && <div className="header-actions">
              <Link href={reportPreviewUrl(base, report)}>Preview</Link>
              <form action={queueReport.bind(null, workspaceSlug)}><input type="hidden" name="id" value={report.id} />
                <button className="button button-secondary" aria-label={`Run CSV for ${report.title}`}>Run CSV</button>
              </form>
            </div>}</td>
          </tr>;
        })}
        {!savedReports.length && <EmptyRow span={4} message="Save a preview to reuse its filters." />}
      </tbody></table></div>
    </ModuleCard>
    <ModuleCard title="Export history">
      <div className="table-wrap"><table className={`data-table ${styles.stacked}`} role="table"><thead role="rowgroup"><tr role="row">
        <th scope="col">Report</th><th scope="col">Requested</th><th scope="col">Status</th><th scope="col">File</th>
      </tr></thead><tbody role="rowgroup">
        {jobs.map((job) => {
          const state = job.status === "READY" && isReportExportExpired(job.completedAt, checkedAt) ? "EXPIRED" : job.status;
          const accessChanged = !available.includes(job.definition.template);
          const failure = state === "FAILED" ? reportFailureLabels[job.failureReason ?? "RUN_FAILED"] ?? reportFailureLabels.RUN_FAILED : "";
          return <tr key={job.id} role="row">
            <td role="cell">{job.definition.title}</td><td role="cell" data-label="Requested">{time.format(job.createdAt)}</td>
            <td role="cell"><ModuleStatus state={accessChanged ? "Unavailable" : state} />{failure && <small className="cell-meta">{failure}</small>}</td>
            <td role="cell">{state === "READY" && !accessChanged && <a href={`${base}/export/${job.id}`}>Download CSV</a>}</td>
          </tr>;
        })}
        {!jobs.length && <EmptyRow span={4} message="Run a saved report or set a schedule to create an export." />}
      </tbody></table></div>
      <div className="header-actions">
        <p className="muted">Downloads are available for seven days.</p>
        <ReportRunRefresh active={active} />
      </div>
    </ModuleCard>
  </div>;
}
