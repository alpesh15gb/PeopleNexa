import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { moduleEmployeeWhere } from "@/lib/module-access";
import { servicePage } from "@/modules/services/shared";

export async function GET(_request: Request, { params }: { params: Promise<{ workspaceSlug: string; jobId: string }> }) {
  const { workspaceSlug, jobId } = await params;
  const workspace = await servicePage(workspaceSlug, "reports");
  if (!/^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i.test(jobId)) notFound();
  const job = await db.exportJob.findFirst({
    where: { id: jobId, tenantId: workspace.tenant.id, ownerId: workspace.user.id, status: "READY" },
    select: { csv: true, employeeIds: true, completedAt: true },
  });
  const expired = !job?.completedAt || job.completedAt.getTime() < Date.now() - 7 * 86_400_000;
  if (!job || !job.csv || expired) notFound();
  const count = await db.employee.count({ where: { AND: [moduleEmployeeWhere(workspace, "reports"), { id: { in: job.employeeIds } }] } });
  if (count !== job.employeeIds.length) notFound();
  return new Response(job.csv, { headers: {
    "Content-Type": "text/csv; charset=utf-8",
    "Content-Disposition": 'attachment; filename="employee-report.csv"',
    "Cache-Control": "private, no-store",
  } });
}
