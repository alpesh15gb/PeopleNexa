"use server";

import { after } from "next/server";
import { db } from "@/lib/db";
import { audit, FormError, formAction, idField, textField } from "./shared";
import { readReportFilters, reportCatalog, reportIntervals, ReportInputError } from "./report-catalog";
import { canReadReport, reportEmployeeScope } from "./report-data";
import { processReportExport } from "./report-engine";

function reportSchedule(form: FormData) {
  const interval = form.get("interval") ?? "0";
  const hours = reportIntervals.find((value) => String(value) === interval);
  if (hours === undefined) throw new FormError("Choose a schedule frequency.");
  return { intervalHours: hours || null, nextRunAt: hours ? new Date(Date.now() + hours * 3_600_000) : null };
}

export async function saveReport(slug: string, form: FormData) {
  await formAction(slug, "reports", "reports", async (workspace) => {
    const filters = (() => {
      try {
        return readReportFilters({
          template: form.get("template"), department: form.get("department"), location: form.get("location"),
          status: form.get("status"), fromDate: form.get("fromDate"), toDate: form.get("toDate"),
        });
      } catch (error) {
        if (error instanceof ReportInputError) throw new FormError(error.message);
        throw error;
      }
    })();
    if (!canReadReport(workspace, filters.template)) throw new FormError("The selected report is unavailable.");
    for (const field of ["department", "location"] as const) {
      const value = filters[field];
      if (value && !await db.employee.findFirst({
        where: { AND: [reportEmployeeScope(workspace, filters.template), { [field]: value }] }, select: { id: true },
      })) throw new FormError(`Choose one of the visible ${field === "department" ? "departments" : "locations"}.`);
    }
    const title = textField(form, "title", 100, false) || reportCatalog[filters.template].title;
    const schedule = reportSchedule(form);
    const job = await db.$transaction(async (tx) => {
      const report = await tx.reportDefinition.create({ data: {
        tenantId: workspace.tenant.id, ownerId: workspace.user.id, title, ...filters, ...schedule,
      } });
      const runNow = form.get("intent") === "run";
      await tx.auditEvent.create({
        data: audit(workspace, "REPORT", report.id, "CREATE", schedule.intervalHours ? "Created a scheduled report." : "Created a report."),
      });
      return runNow ? tx.exportJob.create({
        data: { tenantId: report.tenantId, definitionId: report.id, ownerId: report.ownerId, employeeIds: [] },
        select: { id: true },
      }) : null;
    });
    if (job) after(async () => processReportExport(db, job.id));
  });
}

export async function updateSchedule(slug: string, form: FormData) {
  await formAction(slug, "reports", "reports", async (workspace) => {
    const id = idField(form);
    const schedule = reportSchedule(form);
    await db.$transaction(async (tx) => {
      const report = await tx.reportDefinition.findFirst({
        where: { id, tenantId: workspace.tenant.id, ownerId: workspace.user.id }, select: { template: true },
      });
      if (!report || (schedule.intervalHours && !canReadReport(workspace, report.template))) throw new FormError("The selected report is unavailable.");
      const result = await tx.reportDefinition.updateMany({
        where: { id, tenantId: workspace.tenant.id, ownerId: workspace.user.id },
        data: schedule,
      });
      if (!result.count) throw new FormError("The selected report is unavailable.");
      await tx.auditEvent.create({ data: audit(workspace, "REPORT", id, "SCHEDULE", schedule.intervalHours ? "Scheduled a report export." : "Paused a report schedule.") });
    });
  });
}

export async function queueReport(slug: string, form: FormData) {
  await formAction(slug, "reports", "reports", async (workspace) => {
    const definitionId = idField(form);
    const { tenant, user } = workspace;
    const job = await db.$transaction(async (tx) => {
      const report = await tx.reportDefinition.findFirst({
        where: { id: definitionId, tenantId: tenant.id, ownerId: user.id }, select: { template: true },
      });
      if (!report || !canReadReport(workspace, report.template)) {
        throw new FormError("The selected report is unavailable.");
      }
      const newJob = await tx.exportJob.create({ data: { tenantId: tenant.id, definitionId, ownerId: user.id, employeeIds: [] } });
      await tx.auditEvent.create({ data: audit(workspace, "REPORT", definitionId, "EXPORT", "Queued a report export.") });
      return newJob;
    });
    after(async () => processReportExport(db, job.id));
  });
}
