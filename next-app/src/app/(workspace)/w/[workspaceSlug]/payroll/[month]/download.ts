import "server-only";

import { notFound } from "next/navigation";
import { workspaceAccessWhere } from "@/lib/access";
import { serializable } from "@/modules/identity/security";
import { payrollWorkspace, protectedLegacyPayrollMonth, validPayrollMonth } from "@/modules/payroll/shared";
import { audit } from "@/modules/services/shared";
import { attendanceCsv, registerCsv } from "./csv";

export type PayrollDownloadParams = { params: Promise<{ workspaceSlug: string; month: string }> };

export async function downloadPayroll(request: Request, { params }: PayrollDownloadParams, kind: "attendance" | "register") {
  const { workspaceSlug, month } = await params;
  const context = await payrollWorkspace(workspaceSlug);
  if (!validPayrollMonth(month)) notFound();

  const { tenant, user, membership } = context;
  // Next delegates HEAD requests to GET. Audit only responses that contain the file.
  const head = request.method === "HEAD";
  const csv = await serializable(async (tx) => {
    const authorized = await tx.membership.findFirst({
      where: {
        id: membership.id,
        tenantId: tenant.id,
        userId: user.id,
        role: { grants: { some: { resource: "payroll", action: "manage", scope: "ALL" } } },
        ...workspaceAccessWhere,
      },
      select: { id: true },
    });
    if (!authorized || await protectedLegacyPayrollMonth(tx, tenant.id, month)) return null;

    const period = await tx.payrollPeriod.findFirst({
      where: { tenantId: tenant.id, month, lockedAt: { not: null }, ...(kind === "register" && { nativeGeneratedAt: { not: null } }) },
      select: {
        id: true,
        rows: {
          where: { tenantId: tenant.id, included: true },
          orderBy: [{ branch: "asc" }, { department: "asc" }, { employeeNumber: "asc" }, { id: "asc" }],
          select: {
            employeeNumber: true,
            employeeName: true,
            branch: true,
            department: true,
            workedMinutes: true,
            reviewedWorkedMinutes: true,
            approvedLeaveMinutes: true,
            overtimeMinutes: true,
            ...(kind === "register" && {
              basePaise: true as const,
              grossPaise: true as const,
              deductionsPaise: true as const,
              netPaise: true as const,
            }),
          },
        },
      },
    });
    if (!period || !period.rows.length) return null;

    const content = kind === "attendance" ? attendanceCsv(month, period.rows) : registerCsv(month, period.rows);
    if (content === null) return null;

    if (!head) {
      const action = kind === "attendance" ? "payroll.attendance-exported" : "payroll.register-downloaded";
      const rowCount = period.rows.length;
      await tx.auditEvent.create({
        data: audit(context, "payrollPeriod", period.id, action, `Downloaded ${rowCount} payroll ${rowCount === 1 ? "row" : "rows"}.`),
      });
    }
    return content;
  });
  if (csv === null) notFound();

  const filename = `payroll-${kind}-${month}.csv`;
  return new Response(head ? null : csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
