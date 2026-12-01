import type { PrismaClient } from "@prisma/client";
import { workspaceAccessWhere, workspaceMembershipSelect } from "@/lib/access";
import { moduleEmployeeWhere } from "@/lib/module-access";

const JOB_TIMEOUT = 5 * 60 * 1000;
const ROW_LIMIT = 5000;

function csvCell(value: string) {
  const safe = /^[\s]*[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return `"${safe.replaceAll('"', '""')}"`;
}

async function claimExport(db: PrismaClient, id: string) {
  const claimedAt = new Date();
  const timeout = new Date(claimedAt.getTime() - JOB_TIMEOUT);
  const claim = await db.exportJob.updateMany({
    where: { id, OR: [{ status: "QUEUED" }, { status: "RUNNING", claimedAt: { lt: timeout } }] },
    data: { status: "RUNNING", claimedAt },
  });
  return claim.count ? claimedAt : null;
}

export async function processReportExport(db: PrismaClient, id: string) {
  const claimedAt = await claimExport(db, id);
  if (!claimedAt) return;
  const guard = { id, status: "RUNNING", claimedAt };
  try {
    const job = await db.exportJob.findUniqueOrThrow({ where: { id }, include: { definition: true } });
    const membership = await db.membership.findUnique({
      where: { tenantId_userId: { tenantId: job.tenantId, userId: job.ownerId }, ...workspaceAccessWhere },
      select: { ...workspaceMembershipSelect, user: { select: { id: true, email: true, name: true } }, tenant: true },
    });
    if (!membership || !membership.role.grants.some((grant) => grant.resource === "reports" && grant.action === "read")) {
      await db.exportJob.updateMany({ where: guard, data: { status: "FAILED", completedAt: new Date() } });
      return;
    }
    const scope = moduleEmployeeWhere({ user: membership.user, tenant: membership.tenant, membership }, "reports");
    const records = await db.employee.findMany({
      where: { AND: [scope, { department: job.definition.department ?? undefined, status: job.definition.status ?? undefined }] },
      select: { id: true, employeeNumber: true, firstName: true, lastName: true, jobTitle: true, department: true, location: true, status: true, startDate: true },
      orderBy: [{ lastName: "asc" }, { firstName: "asc" }, { id: "asc" }],
      take: ROW_LIMIT + 1,
    });
    if (records.length > ROW_LIMIT) throw new Error("Export exceeds row limit. Refine the report filters.");
    const rows = records.map(({ employeeNumber, firstName, lastName, jobTitle, department, location, status, startDate }) =>
      [employeeNumber, `${firstName} ${lastName}`, jobTitle, department, location, status, startDate?.toISOString().slice(0, 10) ?? ""].map(csvCell).join(","));
    const csv = ["Employee ID,Name,Job title,Department,Location,Status,Start date", ...rows].join("\r\n");
    await db.exportJob.updateMany({
      where: guard,
      data: { status: "READY", csv, employeeIds: records.map(({ id }) => id), completedAt: new Date() },
    });
  } catch (error) {
    await db.exportJob.updateMany({ where: guard, data: { status: "FAILED", completedAt: new Date() } });
    console.error("Report export failed", id, error instanceof Error ? error.name : "unknown");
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
    const nextRunAt = new Date(now.getTime() + report.intervalHours * 3_600_000);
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
}
