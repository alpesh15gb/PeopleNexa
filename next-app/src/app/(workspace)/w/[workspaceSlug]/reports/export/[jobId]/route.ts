import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { reportCatalog } from "@/modules/services/report-catalog";
import { canDownloadReport } from "@/modules/services/report-data";
import { isReportExportExpired } from "@/modules/services/report-engine";
import { servicePage } from "@/modules/services/shared";

export async function GET(_request: Request, { params }: { params: Promise<{ workspaceSlug: string; jobId: string }> }) {
  const { workspaceSlug, jobId } = await params;
  const workspace = await servicePage(workspaceSlug, "reports");
  if (!/^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i.test(jobId)) notFound();
  const job = await db.exportJob.findFirst({
    where: { id: jobId, tenantId: workspace.tenant.id, ownerId: workspace.user.id, status: "READY" },
    select: { csv: true, employeeIds: true, recordIds: true, completedAt: true, definition: { select: { ownerId: true, template: true } } },
  });
  if (!job || job.definition.ownerId !== workspace.user.id || !job.csv || isReportExportExpired(job.completedAt)) notFound();
  if (!await canDownloadReport(db, workspace, job.definition.template, job)) notFound();
  return new Response(job.csv, { headers: {
    "Content-Type": "text/csv; charset=utf-8",
    "Content-Disposition": `attachment; filename="${reportCatalog[job.definition.template].filename}"`,
    "Cache-Control": "private, no-store",
  } });
}
