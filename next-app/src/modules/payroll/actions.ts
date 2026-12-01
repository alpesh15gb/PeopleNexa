"use server";

import type { PayrollPeriod } from "@prisma/client";
import { audit, bounded, check, field, isUuid, numeric, type FormResult, type Tx } from "@/modules/workforce/common";
import { payrollMonthBounds } from "./attendance";
import { parseRupees } from "./calculation";
import {
  indiaMonth, needsAttendanceReview, payrollCohort, payrollCommand, payPreviewToken, previewAmounts, profilesFor,
  protectedLegacyPayrollMonth, validPayrollMonth,
} from "./shared";

function periodKey(tenantId: string, month: string) {
  check(validPayrollMonth(month), "Choose a valid payroll month.");
  return { tenantId_month: { tenantId, month } };
}

async function requirePeriod(tx: Tx, tenantId: string, month: string, version: number) {
  const key = periodKey(tenantId, month);
  check(!await protectedLegacyPayrollMonth(tx, tenantId, month), "Payroll for this month already exists in Payroll history.");
  const period = await tx.payrollPeriod.findUnique({ where: key });
  check(period && period.version === version, "This payroll month changed. Reload and try again.");
  return period;
}

async function updatePeriod(tx: Tx, period: PayrollPeriod, change: { lockedAt?: Date; nativeGeneratedAt?: Date } = {}) {
  const result = await tx.payrollPeriod.updateMany({
    where: { tenantId: period.tenantId, id: period.id, version: period.version },
    data: { ...change, version: { increment: 1 } },
  });
  check(result.count === 1, "This payroll month changed. Reload and try again.");
}

function periodRows(period: PayrollPeriod) {
  return { tenantId: period.tenantId, periodId: period.id };
}

async function requireRow(tx: Tx, period: PayrollPeriod, rowId: string) {
  check(isUuid(rowId), "Choose an employee from this payroll month.");
  const row = await tx.payrollRow.findFirst({ where: { ...periodRows(period), id: rowId } });
  check(row, "This employee is unavailable in the selected payroll month.");
  return row;
}

function amount(form: FormData, name: string, label: string, optional = false) {
  const value = field(form, name);
  const paise = parseRupees(optional && !value ? "0" : value);
  check(paise !== null, `Enter ${label} in rupees with up to two decimal places.`);
  return paise;
}

export async function startPayrollPeriod(slug: string, month: string, _state: FormResult, _form: FormData) {
  return payrollCommand(slug, async (tx, context) => {
    const tenantId = context.tenant.id;
    const key = periodKey(tenantId, month);
    check(month <= indiaMonth(), "Choose the current month or an earlier month.");
    check(!await protectedLegacyPayrollMonth(tx, tenantId, month), "Payroll for this month already exists in Payroll history.");
    const existing = await tx.payrollPeriod.findUnique({ where: key, select: { id: true } });
    check(!existing, "This payroll month is already open.");
    const cohort = await payrollCohort(tx, tenantId, month, []);
    const period = await tx.payrollPeriod.create({ data: { tenantId, month } });
    await tx.payrollRow.createMany({ data: cohort.map((row) => ({ ...row, tenantId, periodId: period.id })) });
    await audit(tx, context, "PayrollPeriod", period.id, "start", `Opened the ${month} payroll review for ${cohort.length} employees.`);
    return "Payroll review is open.";
  });
}

export async function refreshPayrollPeriod(slug: string, month: string, version: number, _state: FormResult, _form: FormData) {
  return payrollCommand(slug, async (tx, context) => {
    const period = await requirePeriod(tx, context.tenant.id, month, version);
    check(!period.lockedAt, "This month's attendance is locked.");
    const scope = periodRows(period);
    const rows = await tx.payrollRow.findMany({ where: scope });
    const prior = new Map(rows.map((row) => [row.employeeId, row]));
    const cohort = await payrollCohort(tx, period.tenantId, month, rows.map((row) => row.employeeId));
    const added = cohort.filter((row) => !prior.has(row.employeeId));
    if (added.length) await tx.payrollRow.createMany({ data: added.map((row) => ({ ...row, ...scope })) });
    let changed = 0;
    for (const row of cohort) {
      const previous = prior.get(row.employeeId);
      if (!previous || previous.sourceFingerprint === row.sourceFingerprint) continue;
      const { employeeId, ...data } = row;
      const issues = previous.reviewNote ? [...data.issues, "Attendance or employee details changed after review."] : data.issues;
      await tx.payrollRow.updateMany({ where: { ...scope, employeeId }, data: {
        ...data, issues, reviewNote: null, reviewedWorkedMinutes: null, overtimeMinutes: 0,
      } });
      changed++;
    }
    await updatePeriod(tx, period);
    await audit(tx, context, "PayrollPeriod", period.id, "refresh", `Refreshed ${month} attendance. Added ${added.length} rows and updated ${changed}.`);
    return "Attendance refreshed. Check any rows that need review.";
  });
}

export async function addFormerPayrollEmployee(slug: string, month: string, version: number, _state: FormResult, form: FormData) {
  return payrollCommand(slug, async (tx, context) => {
    const period = await requirePeriod(tx, context.tenant.id, month, version);
    check(!period.lockedAt, "This month's attendance is locked.");
    const employeeNumber = bounded(form, "employeeNumber", "the employee number", 30);
    const employee = await tx.employee.findFirst({ where: { tenantId: period.tenantId, employeeNumber, status: "INACTIVE",
      NOT: { legacyAssignment: { is: { loginOnly: true } } },
      startDate: { lt: payrollMonthBounds(month).nextMonth },
    }, select: { id: true } });
    check(employee, "No former employee with that number is available for this month.");
    const scope = periodRows(period);
    const existing = await tx.payrollRow.findFirst({ where: { ...scope, employeeId: employee.id }, select: { id: true } });
    check(!existing, "This employee is already in the review.");
    const [source] = await payrollCohort(tx, period.tenantId, month, [employee.id], employee.id);
    check(source, "Attendance could not be read for this employee.");
    const row = await tx.payrollRow.create({ data: { ...source, ...scope } });
    await updatePeriod(tx, period);
    await audit(tx, context, "PayrollRow", row.id, "add_former_employee", `Added a former employee to the ${month} payroll review.`);
    return "Former employee added. Review their attendance before locking the month.";
  });
}

export async function reviewPayrollAttendance(slug: string, month: string, rowId: string, version: number, _state: FormResult, form: FormData) {
  return payrollCommand(slug, async (tx, context) => {
    const period = await requirePeriod(tx, context.tenant.id, month, version);
    check(!period.lockedAt, "This month's attendance is locked.");
    const row = await requireRow(tx, period, rowId);
    const note = bounded(form, "note", "a review reason", 500);
    const { start, end } = payrollMonthBounds(month);
    const maxMinutes = (end.getTime() - start.getTime()) / 60_000;
    const reviewedWorkedMinutes = field(form, "reviewedWorkedMinutes")
      ? numeric(form, "reviewedWorkedMinutes", "reviewed worked minutes", 0, maxMinutes) : null;
    const overtimeMinutes = numeric(form, "overtimeMinutes", "overtime minutes within worked time", 0, reviewedWorkedMinutes ?? row.workedMinutes);
    const included = field(form, "included") === "on";
    await tx.payrollRow.updateMany({ where: { ...periodRows(period), id: row.id }, data: {
      reviewNote: note, reviewedWorkedMinutes, overtimeMinutes, included,
    } });
    await updatePeriod(tx, period);
    await audit(tx, context, "PayrollRow", row.id, "review_attendance", `Reviewed ${month} payroll attendance. Included: ${included ? "yes" : "no"}.`);
    return "Attendance review saved.";
  });
}

export async function lockPayrollPeriod(slug: string, month: string, version: number, _state: FormResult, _form: FormData) {
  return payrollCommand(slug, async (tx, context) => {
    const period = await requirePeriod(tx, context.tenant.id, month, version);
    check(!period.lockedAt, "This month's attendance is already locked.");
    check(payrollMonthBounds(month).end <= new Date(), "Lock attendance after the month ends in India.");
    const rows = await tx.payrollRow.findMany({ where: periodRows(period) });
    check(rows.some((row) => row.included), "Include at least one employee before locking attendance.");
    check(!rows.some(needsAttendanceReview), "Review each attendance exception before locking this month.");
    const cohort = await payrollCohort(tx, period.tenantId, month, rows.map((row) => row.employeeId));
    const fingerprints = new Map(rows.map((row) => [row.employeeId, row.sourceFingerprint]));
    check(cohort.length === rows.length && cohort.every((row) => fingerprints.get(row.employeeId) === row.sourceFingerprint),
      "Attendance or employee details changed. Refresh attendance and review the changes first.");
    await updatePeriod(tx, period, { lockedAt: new Date() });
    await audit(tx, context, "PayrollPeriod", period.id, "lock_attendance", `Locked the reviewed ${month} attendance inputs.`);
    return "Attendance locked. Choose how to process payroll.";
  });
}

export async function savePayProfile(slug: string, month: string, rowId: string, version: number, _state: FormResult, form: FormData) {
  return payrollCommand(slug, async (tx, context) => {
    const period = await requirePeriod(tx, context.tenant.id, month, version);
    check(period.lockedAt && !period.nativeGeneratedAt, "Pay setup is available after attendance is locked and before the native run is generated.");
    const row = await requireRow(tx, period, rowId);
    check(row.included, "Pay can only be set up for an employee included in the month.");
    const { tenantId } = period;
    const employeeId = row.employeeId;
    const effectiveMonth = month;
    const data = {
      basePaise: amount(form, "base", "a monthly base amount"),
      recurringEarningsPaise: amount(form, "recurringEarnings", "recurring earnings", true),
      recurringDeductionsPaise: amount(form, "recurringDeductions", "recurring deductions", true),
    };
    await tx.payrollPayProfile.upsert({ where: { tenantId_employeeId_effectiveMonth: { tenantId, employeeId, effectiveMonth } },
      create: { tenantId, employeeId, effectiveMonth, ...data }, update: { ...data, version: { increment: 1 } } });
    await updatePeriod(tx, period);
    await audit(tx, context, "PayrollRow", row.id, "save_pay_setup", `Saved recurring pay effective ${month}.`);
    return "Pay setup saved for this month onward.";
  });
}

export async function savePayrollAmounts(slug: string, month: string, rowId: string, version: number, _state: FormResult, form: FormData) {
  return payrollCommand(slug, async (tx, context) => {
    const period = await requirePeriod(tx, context.tenant.id, month, version);
    check(period.lockedAt && !period.nativeGeneratedAt, "Pay adjustments are available after attendance is locked and before payroll is generated.");
    const row = await requireRow(tx, period, rowId);
    check(row.included, "Pay adjustments apply to employees included in the month.");
    const additionalEarningsPaise = amount(form, "additionalEarnings", "extra earnings", true);
    const additionalDeductionsPaise = amount(form, "additionalDeductions", "extra deductions", true);
    const payNote = bounded(form, "note", "an adjustment reason", 500, additionalEarningsPaise > 0 || additionalDeductionsPaise > 0);
    await tx.payrollRow.updateMany({ where: { ...periodRows(period), id: row.id }, data: { additionalEarningsPaise,
      additionalDeductionsPaise, payNote: payNote || null,
    } });
    await updatePeriod(tx, period);
    await audit(tx, context, "PayrollRow", row.id, "adjust_pay", `Updated one-time pay amounts for ${month}.`);
    return "One-time pay amounts saved.";
  });
}

export async function runNativePayroll(slug: string, month: string, version: number, previewToken: string, _state: FormResult, form: FormData) {
  return payrollCommand(slug, async (tx, context) => {
    const period = await requirePeriod(tx, context.tenant.id, month, version);
    check(period.lockedAt && !period.nativeGeneratedAt, "Lock attendance first. A generated payroll run is frozen.");
    check(field(form, "confirmed") === "on", "Confirm that Finance reviewed all pay and deduction amounts.");
    const rows = await tx.payrollRow.findMany({ where: { ...periodRows(period), included: true } });
    check(rows.length, "This month has no included employees.");
    const profiles = await profilesFor(tx, period.tenantId, rows.map((row) => row.employeeId), month);
    check(previewToken === payPreviewToken(rows, profiles), "Pay setup changed. Review the preview and confirm again.");
    for (const row of rows) {
      const profile = profiles.get(row.employeeId);
      check(profile, `Set up recurring pay for employee ${row.employeeNumber} before generating payroll.`);
      const totals = previewAmounts(row, profile);
      check(totals, `Review the pay or deduction amounts for employee ${row.employeeNumber}.`);
      await tx.payrollRow.updateMany({ where: { ...periodRows(period), id: row.id }, data: {
        basePaise: profile.basePaise, recurringEarningsPaise: profile.recurringEarningsPaise,
        recurringDeductionsPaise: profile.recurringDeductionsPaise, ...totals,
      } });
    }
    await updatePeriod(tx, period, { nativeGeneratedAt: new Date() });
    await audit(tx, context, "PayrollPeriod", period.id, "generate_native", `Generated the ${month} payroll register for ${rows.length} employees.`);
    return "Payroll register generated and locked.";
  });
}
