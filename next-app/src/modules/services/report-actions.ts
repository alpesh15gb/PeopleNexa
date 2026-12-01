"use server";

import { after } from "next/server";
import { EmployeeStatus } from "@prisma/client";
import { db } from "@/lib/db";
import { moduleEmployeeWhere } from "@/lib/module-access";
import { audit, FormError, formAction, idField, textField } from "./shared";
import { processReportExport } from "./report-engine";

export async function saveReport(slug: string, form: FormData) {
  await formAction(slug, "reports", "reports", async (workspace) => {
    const title = textField(form, "title", 100);
    const department = textField(form, "department", 100, false);
    const status = textField(form, "status", 30, false);
    if (status && !Object.values(EmployeeStatus).includes(status as EmployeeStatus)) throw new FormError("Choose an employee status.");
    if (department && !await db.employee.findFirst({
      where: { AND: [moduleEmployeeWhere(workspace, "reports"), { department }] }, select: { id: true },
    })) throw new FormError("Choose one of the visible departments.");
    await db.$transaction(async (tx) => {
      const report = await tx.reportDefinition.create({ data: {
        tenantId: workspace.tenant.id, ownerId: workspace.user.id, title,
        department: department || null, status: status ? status as EmployeeStatus : null,
      } });
      await tx.auditEvent.create({ data: audit(workspace, "REPORT", report.id, "CREATE", "Created a report definition.") });
    });
  });
}

export async function updateSchedule(slug: string, form: FormData) {
  await formAction(slug, "reports", "reports", async (workspace) => {
    const id = idField(form);
    const hours = Number(textField(form, "interval", 3));
    if (![0, 24, 168].includes(hours)) throw new FormError("Choose a schedule frequency.");
    await db.$transaction(async (tx) => {
      const result = await tx.reportDefinition.updateMany({
        where: { id, tenantId: workspace.tenant.id, ownerId: workspace.user.id },
        data: { intervalHours: hours || null, nextRunAt: hours ? new Date(Date.now() + hours * 3_600_000) : null },
      });
      if (!result.count) throw new FormError("The selected report is unavailable.");
      await tx.auditEvent.create({ data: audit(workspace, "REPORT", id, "SCHEDULE", hours ? "Scheduled a report export." : "Paused a report schedule.") });
    });
  });
}

export async function queueReport(slug: string, form: FormData) {
  await formAction(slug, "reports", "reports", async (workspace) => {
    const definitionId = idField(form);
    const { tenant, user } = workspace;
    const job = await db.$transaction(async (tx) => {
      if (!await tx.reportDefinition.findFirst({ where: { id: definitionId, tenantId: tenant.id, ownerId: user.id }, select: { id: true } })) {
        throw new FormError("The selected report is unavailable.");
      }
      const newJob = await tx.exportJob.create({ data: { tenantId: tenant.id, definitionId, ownerId: user.id, employeeIds: [] } });
      await tx.auditEvent.create({ data: audit(workspace, "REPORT", definitionId, "EXPORT", "Queued an employee report export.") });
      return newJob;
    });
    after(async () => processReportExport(db, job.id));
  });
}
