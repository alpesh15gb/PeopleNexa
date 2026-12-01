import "server-only";

import { createHash } from "node:crypto";
import { Prisma, type PayrollPayProfile, type PayrollRow } from "@prisma/client";
import { refresh, revalidatePath } from "next/cache";
import { notFound } from "next/navigation";
import { hasTenantGrant, workspaceAccessWhere, workspaceMembershipSelect, type WorkspaceContext } from "@/lib/access";
import { requireWorkspace } from "@/lib/auth";
import { db } from "@/lib/db";
import { check, WorkflowError, type FormResult, type Tx } from "@/modules/workforce/common";
import { payrollAttendance, payrollMonthBounds } from "./attendance";
import { calculatePayroll } from "./calculation";

export function validPayrollMonth(month: string) {
  return /^20\d{2}-(?:0[1-9]|1[0-2])$/.test(month);
}

export function indiaMonth(now = new Date()) {
  return new Date(now.getTime() + 330 * 60_000).toISOString().slice(0, 7);
}

export function previousIndiaMonth(now = new Date()) {
  const current = new Date(`${indiaMonth(now)}-01T00:00:00Z`);
  current.setUTCMonth(current.getUTCMonth() - 1);
  return current.toISOString().slice(0, 7);
}

export async function payrollWorkspace(slug: string) {
  const context = await requireWorkspace(slug);
  if (!hasTenantGrant(context, "payroll", "manage")) notFound();
  return context;
}

export async function protectedLegacyPayrollMonth(tx: Pick<Tx, "$queryRaw">, tenantId: string, month: string) {
  const [result] = await tx.$queryRaw<{ protected: boolean }[]>`
    SELECT EXISTS (
      SELECT 1 FROM "LegacyOperation"
      WHERE "tenantId" = ${tenantId}::uuid AND kind = 'payrollRun' AND period = ${month}
        AND COALESCE(payload ->> 'status', '') <> 'cancelled'
    ) AS protected
  `;
  return result.protected;
}

export async function payrollCommand(slug: string, callback: (tx: Tx, context: WorkspaceContext) => Promise<string>): Promise<FormResult> {
  const session = await payrollWorkspace(slug);
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const message = await db.$transaction(async (tx) => {
        const membership = await tx.membership.findFirst({
          where: { id: session.membership.id, tenantId: session.tenant.id, userId: session.user.id, ...workspaceAccessWhere },
          select: workspaceMembershipSelect,
        });
        check(membership, "Your workspace access changed. Reload and try again.");
        const context = { ...session, membership } satisfies WorkspaceContext;
        check(hasTenantGrant(context, "payroll", "manage"), "Your payroll access changed. Reload and try again.");
        return callback(tx, context);
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 30_000 });
      revalidatePath(`/w/${slug}/payroll`);
      refresh();
      return { message };
    } catch (error) {
      if (error instanceof WorkflowError) return { error: error.message };
      if (!(error instanceof Prisma.PrismaClientKnownRequestError)) throw error;
      if (error.code === "P2034") continue;
      if (error.code === "P2002") return { error: "This payroll record already exists. Open the month again to see it." };
      throw error;
    }
  }
  return { error: "Someone changed payroll while you were working. Reload before trying again." };
}

export async function payrollCohort(tx: Tx, tenantId: string, month: string, existing: readonly string[], onlyEmployeeId?: string) {
  const { firstDay, nextMonth } = payrollMonthBounds(month);
  const employees = await tx.employee.findMany({
    where: {
      tenantId,
      id: onlyEmployeeId,
      NOT: { legacyAssignment: { is: { loginOnly: true } } },
      OR: [{ startDate: { lt: nextMonth } }, { startDate: null }, { id: { in: [...existing] } }],
    },
    orderBy: { id: "asc" },
    select: { id: true, employeeNumber: true, firstName: true, lastName: true, location: true, department: true, status: true, startDate: true },
  });
  const attendance = await payrollAttendance(tx, tenantId, month, employees);
  const retained = new Set(existing);
  return employees.flatMap((employee) => {
    const source = attendance.get(employee.id);
    check(source, "Attendance could not be read for an employee. Refresh and try again.");
    if (!retained.has(employee.id) && employee.status === "INACTIVE" && !source.hasActivity) return [];
    const data = {
      employeeId: employee.id,
      employeeNumber: employee.employeeNumber,
      employeeName: `${employee.firstName} ${employee.lastName}`,
      branch: employee.location,
      department: employee.department,
      workedMinutes: source.workedMinutes,
      approvedLeaveMinutes: source.approvedLeaveMinutes,
      issues: [...source.issues],
    };
    if (employee.status === "INACTIVE") data.issues.push("Inactive employee. Review whether this month includes final pay.");
    if (employee.startDate && employee.startDate > firstDay) data.issues.push("Employment started during or after this month. Check scope and any pay proration.");
    const sourceFingerprint = createHash("sha256").update(JSON.stringify([data, source.fingerprint])).digest("hex");
    return [{ ...data, sourceFingerprint }];
  });
}

export async function profilesFor(tx: Pick<Tx, "payrollPayProfile">, tenantId: string, employeeIds: string[], month: string) {
  const profiles = await tx.payrollPayProfile.findMany({
    where: { tenantId, employeeId: { in: employeeIds }, effectiveMonth: { lte: month } },
    orderBy: [{ employeeId: "asc" }, { effectiveMonth: "desc" }],
    distinct: ["employeeId"],
  });
  return new Map(profiles.map((profile) => [profile.employeeId, profile]));
}

export function needsAttendanceReview(row: Pick<PayrollRow, "issues" | "included" | "reviewNote">) {
  return (row.issues.length > 0 || !row.included) && !row.reviewNote;
}

export function payPreviewToken(rows: PayrollRow[], profiles: Map<string, PayrollPayProfile>) {
  return createHash("sha256").update(JSON.stringify(rows.filter((row) => row.included).map((row) => {
    const profile = profiles.get(row.employeeId);
    return [row.id, row.additionalEarningsPaise, row.additionalDeductionsPaise, profile?.id, profile?.version];
  }).sort(([left], [right]) => String(left).localeCompare(String(right))))).digest("hex");
}

export function previewAmounts(row: PayrollRow, profile: PayrollPayProfile) {
  try {
    return calculatePayroll({
      basePaise: profile.basePaise,
      recurringEarningsPaise: profile.recurringEarningsPaise,
      recurringDeductionsPaise: profile.recurringDeductionsPaise,
      additionalEarningsPaise: row.additionalEarningsPaise,
      additionalDeductionsPaise: row.additionalDeductionsPaise,
    });
  } catch (error) {
    if (error instanceof RangeError) return null;
    throw error;
  }
}
