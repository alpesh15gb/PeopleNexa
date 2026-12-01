import { decimalRupees } from "@/modules/payroll/calculation";

type AttendanceRow = {
  employeeNumber: string;
  employeeName: string;
  branch: string;
  department: string;
  workedMinutes: number;
  reviewedWorkedMinutes: number | null;
  approvedLeaveMinutes: number;
  overtimeMinutes: number;
};

type RegisterRow = AttendanceRow & {
  basePaise: number | null;
  grossPaise: number | null;
  deductionsPaise: number | null;
  netPaise: number | null;
};

const attendanceHeader = "payroll_month,employee_number,employee_name,branch,department,worked_minutes,approved_leave_minutes,overtime_minutes";
const registerHeader = `${attendanceHeader},base_inr,gross_inr,deductions_inr,net_inr`;

function csvText(value: string) {
  const safe = /^[\s\u0000]*[=+\-@＝＋－＠\t\r\n]/u.test(value) ? `'${value}` : value;
  return `"${safe.replaceAll('"', '""')}"`;
}

function attendanceCells(month: string, row: AttendanceRow) {
  return [month, row.employeeNumber, row.employeeName, row.branch, row.department].map(csvText).concat(
    String(row.reviewedWorkedMinutes ?? row.workedMinutes),
    String(row.approvedLeaveMinutes),
    String(row.overtimeMinutes),
  );
}

export function attendanceCsv(month: string, rows: AttendanceRow[]) {
  return [attendanceHeader, ...rows.map((row) => attendanceCells(month, row).join(","))].join("\r\n");
}

export function registerCsv(month: string, rows: RegisterRow[]) {
  const lines = [registerHeader];
  for (const row of rows) {
    const { basePaise, grossPaise, deductionsPaise, netPaise } = row;
    if (basePaise === null || grossPaise === null || deductionsPaise === null || netPaise === null) return null;
    lines.push(attendanceCells(month, row).concat([basePaise, grossPaise, deductionsPaise, netPaise].map(decimalRupees)).join(","));
  }
  return lines.join("\r\n");
}
