import type { PrismaClient } from "@prisma/client";
import { workspaceAccessWhere, workspaceMembershipSelect, type WorkspaceContext } from "@/lib/access";
import { reportCatalog } from "./report-catalog";
import { canReadReport, readReportRows, ReportLimitError, reportRowLimit } from "./report-data";

const JOB_TIMEOUT = 5 * 60 * 1000;
const EXPORT_LIFETIME = 7 * 86_400_000;
export const reportWorkerId = "scheduled-exports";
export const reportWorkerInterval = 30_000;

export function reportWorkerStatus(heartbeat: { healthy: boolean; checkedAt: Date } | null, now = Date.now()) {
  if (!heartbeat) return "Worker has not checked in";
  if (!heartbeat.healthy) return "Worker reported a problem";
  if (heartbeat.checkedAt.getTime() < now - 4 * reportWorkerInterval) return "Worker check is overdue";
  return "READY";
}

export function isReportExportExpired(completedAt: Date | null, now = Date.now()) {
  return !completedAt || completedAt.getTime() < now - EXPORT_LIFETIME;
}

function csvCell(value: string) {
  const safe = /^[\s]*[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return `"${safe.replaceAll('"', '""')}"`;
}

function csvLine(cells: string[]) {
  return cells.map(csvCell).join(",");
}

async function reportOwner(db: PrismaClient, tenantId: string, userId: string): Promise<WorkspaceContext | null> {
  const record = await db.membership.findUnique({
    where: {
      tenantId_userId: { tenantId, userId },
      user: { legacyLoginDisabled: false, mustChangePassword: false },
      ...workspaceAccessWhere,
    },
    select: {
      ...workspaceMembershipSelect,
      user: { select: { id: true, email: true, name: true } },
      tenant: { select: { id: true, slug: true, name: true } },
    },
  });
  if (!record) return null;
  const { user, tenant, ...membership } = record;
  return { user, tenant, membership };
}

async function claimExport(db: PrismaClient, id: string) {
  const claimedAt = new Date();
  const timeout = new Date(claimedAt.getTime() - JOB_TIMEOUT);
  const claim = await db.exportJob.updateMany({
    where: { id, OR: [{ status: "QUEUED" }, { status: "RUNNING", claimedAt: { lt: timeout } }] },
    data: { status: "RUNNING", claimedAt, failureReason: null },
  });
  return claim.count ? claimedAt : null;
}

export async function processReportExport(db: PrismaClient, id: string) {
  const claimedAt = await claimExport(db, id);
  if (!claimedAt) return;
  const guard = { id, status: "RUNNING", claimedAt };
  try {
    const job = await db.exportJob.findUniqueOrThrow({ where: { id }, include: { definition: true } });
    const { definition } = job;
    const workspace = await reportOwner(db, job.tenantId, job.ownerId);
    if (definition.ownerId !== job.ownerId || !workspace || !canReadReport(workspace, definition.template)) {
      await db.exportJob.updateMany({ where: guard, data: { status: "FAILED", failureReason: "ACCESS_CHANGED", completedAt: new Date() } });
      return;
    }
    const rows = await readReportRows(db, workspace, definition, reportRowLimit + 1);
    if (rows.length > reportRowLimit) throw new ReportLimitError();
    const catalog = reportCatalog[definition.template];
    const header = definition.template === "EMPLOYEE_ROSTER" ? catalog.columns.join(",") : csvLine(catalog.columns);
    const csv = [header, ...rows.map(({ values }) => csvLine(values))].join("\r\n");
    await db.exportJob.updateMany({
      where: guard,
      data: {
        status: "READY", csv, employeeIds: [...new Set(rows.map(({ employeeId }) => employeeId))],
        recordIds: definition.template === "EMPLOYEE_ROSTER" ? [] : rows.map(({ id }) => id), completedAt: new Date(),
      },
    });
  } catch (error) {
    const failureReason = error instanceof ReportLimitError ? "ROW_LIMIT" : "RUN_FAILED";
    await db.exportJob.updateMany({ where: guard, data: { status: "FAILED", failureReason, completedAt: new Date() } });
    if (failureReason === "RUN_FAILED") console.error("Report export failed", id, error instanceof Error ? error.name : "unknown");
  }
}

export async function runReportTasks(db: PrismaClient) {
  const now = new Date();
  const due = await db.reportDefinition.findMany({
    where: { nextRunAt: { lte: now }, intervalHours: { not: null } },
    orderBy: { nextRunAt: "asc" },
    take: 25,
  });
  for (const report of due) {
    if (!report.nextRunAt || !report.intervalHours) continue;
    const workspace = await reportOwner(db, report.tenantId, report.ownerId);
    if (!workspace || !canReadReport(workspace, report.template)) {
      await db.reportDefinition.updateMany({
        where: { id: report.id, nextRunAt: report.nextRunAt }, data: { intervalHours: null, nextRunAt: null },
      });
      continue;
    }
    const interval = report.intervalHours * 3_600_000;
    const dueAt = report.nextRunAt.getTime();
    const nextRunAt = new Date(dueAt + (Math.floor((now.getTime() - dueAt) / interval) + 1) * interval);
    await db.$transaction(async (tx) => {
      const updated = await tx.reportDefinition.updateMany({ where: { id: report.id, nextRunAt: report.nextRunAt }, data: { nextRunAt } });
      if (updated.count && report.nextRunAt) {
        await tx.exportJob.create({
          data: { tenantId: report.tenantId, definitionId: report.id, ownerId: report.ownerId, runKey: report.nextRunAt.toISOString(), employeeIds: [] },
        });
      }
    });
  }
  const jobs = await db.exportJob.findMany({
    where: { OR: [{ status: "QUEUED" }, { status: "RUNNING", claimedAt: { lt: new Date(now.getTime() - JOB_TIMEOUT) } }] },
    orderBy: { createdAt: "asc" },
    select: { id: true },
    take: 25,
  });
  for (const job of jobs) await processReportExport(db, job.id);
  await db.exportJob.updateMany({
    where: { status: "READY", completedAt: { lt: new Date(now.getTime() - EXPORT_LIFETIME) } },
    data: { status: "EXPIRED", csv: null, employeeIds: [], recordIds: [] },
  });
}
