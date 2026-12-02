import "server-only";

import { db } from "@/lib/db";
import { payrollMonthBounds } from "./attendance";
import { indiaMonth, needsAttendanceReview, payrollWorkspace, payPreviewToken, previewAmounts, previousIndiaMonth, profilesFor,
  protectedLegacyPayrollMonth, validPayrollMonth } from "./shared";

const PAGE_SIZE = 25;
type PayTotals = { grossPaise: number; deductionsPaise: number; netPaise: number };

export async function getPayrollPage(slug: string, query: { month?: string; branch?: string; department?: string; page?: string; attention?: string }) {
  const context = await payrollWorkspace(slug);
  const tenantId = context.tenant.id;
  const defaultMonth = previousIndiaMonth();
  const currentMonth = indiaMonth();
  const invalidMonth = Boolean(query.month && (!validPayrollMonth(query.month) || query.month > currentMonth));
  const month = !invalidMonth && query.month ? query.month : defaultMonth;
  const monthClosed = payrollMonthBounds(month).end <= new Date();
  const archived = await protectedLegacyPayrollMonth(db, tenantId, month);

  const [months, currentPeriod] = await db.$transaction([
    db.payrollPeriod.findMany({ where: { tenantId }, select: { month: true }, orderBy: { month: "desc" } }),
    db.payrollPeriod.findUnique({
      where: { tenantId_month: { tenantId, month } },
      include: { rows: { where: { tenantId }, orderBy: [{ employeeName: "asc" }, { employeeNumber: "asc" }, { id: "asc" }] } },
    }),
  ]);
  const period = archived ? null : currentPeriod;
  const rows = period?.rows ?? [];
  const includedRows = rows.filter((row) => row.included);
  const profiles = period?.lockedAt && !period.nativeGeneratedAt
    ? await profilesFor(db, tenantId, includedRows.map((row) => row.employeeId), month) : new Map();
  const branches = [...new Set(rows.map((row) => row.branch))].sort();
  const branch = query.branch && branches.includes(query.branch) ? query.branch : "";
  const branchRows = branch ? rows.filter((row) => row.branch === branch) : rows;
  const departments = [...new Set(branchRows.map((row) => row.department))].sort();
  const department = query.department && departments.includes(query.department) ? query.department : "";
  const scoped = department ? branchRows.filter((row) => row.department === department) : branchRows;

  const computedById = new Map(includedRows.map((row) => {
    const profile = profiles.get(row.employeeId);
    const computed = period?.nativeGeneratedAt && row.grossPaise !== null && row.deductionsPaise !== null && row.netPaise !== null
      ? { grossPaise: row.grossPaise, deductionsPaise: row.deductionsPaise, netPaise: row.netPaise }
      : profile ? previewAmounts(row, profile) : null;
    return [row.id, computed];
  }));
  const missingProfiles = period?.lockedAt && !period.nativeGeneratedAt
    ? includedRows.filter((row) => !profiles.has(row.employeeId)).length : 0;
  const invalidAmounts = includedRows.filter((row) => profiles.has(row.employeeId) && !computedById.get(row.id)).length;
  const attention = query.attention === "attendance" && period && !period.lockedAt ? "attendance"
    : query.attention === "pay" && period?.lockedAt && !period.nativeGeneratedAt ? "pay" : "";
  const filtered = attention === "attendance" ? scoped.filter(needsAttendanceReview)
    : attention === "pay" ? scoped.filter((row) => row.included && !computedById.get(row.id)) : scoped;
  const total = filtered.length;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const requestedPage = Number(query.page);
  const page = Number.isSafeInteger(requestedPage) ? Math.max(1, Math.min(pages, requestedPage)) : 1;
  const totals = includedRows.length && includedRows.every((row) => computedById.get(row.id))
    ? [...computedById.values()].reduce<PayTotals>((sum, amounts) => ({
      grossPaise: sum.grossPaise + (amounts?.grossPaise ?? 0),
      deductionsPaise: sum.deductionsPaise + (amounts?.deductionsPaise ?? 0),
      netPaise: sum.netPaise + (amounts?.netPaise ?? 0),
    }), { grossPaise: 0, deductionsPaise: 0, netPaise: 0 })
    : null;

  // Approved timesheet hours for the month, shown beside clocked time so reviewers can reconcile the two.
  const pageRows = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const { firstDay, nextMonth } = payrollMonthBounds(month);
  const timesheetEntries = pageRows.length ? await db.timeEntry.findMany({
    where: { tenantId, date: { gte: firstDay, lt: nextMonth }, timesheet: { state: "APPROVED", employeeId: { in: pageRows.map((row) => row.employeeId) } } },
    select: { minutes: true, timesheet: { select: { employeeId: true } } },
  }) : [];
  const timesheetMinutes = new Map<string, number>();
  for (const entry of timesheetEntries) {
    timesheetMinutes.set(entry.timesheet.employeeId, (timesheetMinutes.get(entry.timesheet.employeeId) ?? 0) + entry.minutes);
  }

  return {
    month, monthClosed, defaultMonth, currentMonth, invalidMonth, archived, months: months.map((item) => item.month), branches, departments, branch, department, attention,
    page, pages, total,
    period: period && {
      id: period.id, version: period.version, lockedAt: period.lockedAt, nativeGeneratedAt: period.nativeGeneratedAt,
      rows: pageRows.map((row) => ({
        timesheetMinutes: timesheetMinutes.get(row.employeeId) ?? 0,
        id: row.id, employeeId: row.employeeId, employeeName: row.employeeName, employeeNumber: row.employeeNumber,
        branch: row.branch, department: row.department, included: row.included, workedMinutes: row.workedMinutes,
        reviewedWorkedMinutes: row.reviewedWorkedMinutes, approvedLeaveMinutes: row.approvedLeaveMinutes, overtimeMinutes: row.overtimeMinutes,
        issues: row.issues, reviewNote: row.reviewNote, additionalEarningsPaise: row.additionalEarningsPaise,
        additionalDeductionsPaise: row.additionalDeductionsPaise, payNote: row.payNote, profile: profiles.get(row.employeeId) ?? null,
        grossPaise: computedById.get(row.id)?.grossPaise ?? null,
        deductionsPaise: computedById.get(row.id)?.deductionsPaise ?? null,
        netPaise: computedById.get(row.id)?.netPaise ?? null,
      })),
    },
    exceptions: rows.filter(needsAttendanceReview).length, missingProfiles, invalidAmounts,
    included: includedRows.length, previewToken: payPreviewToken(rows, profiles), totals,
  };
}
