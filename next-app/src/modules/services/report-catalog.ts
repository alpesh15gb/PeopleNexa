import { EmployeeStatus, ReportTemplate } from "@prisma/client";

export const reportCatalog = {
  EMPLOYEE_ROSTER: {
    title: "Employee roster",
    description: "Employee records, job titles, departments, locations, status and start dates.",
    dateLabel: "Start date",
    resource: null,
    filename: "employee-report.csv",
    columns: ["Employee ID", "Name", "Job title", "Department", "Location", "Status", "Start date"],
  },
  GOALS_OKRS: {
    title: "Goals and OKRs",
    description: "Submitted goals, objective progress, key result counts and due dates.",
    dateLabel: "Due date",
    resource: "goals",
    filename: "goals-and-okrs.csv",
    columns: ["Employee ID", "Name", "Goal or objective", "Type", "Due date", "Status", "Progress (%)", "Key results"],
  },
  FORMAL_REVIEWS: {
    title: "Formal review progress",
    description: "Evaluation submissions, publication and acknowledgment by review cycle.",
    dateLabel: "Cycle due date",
    resource: "performance",
    filename: "formal-review-progress.csv",
    columns: ["Employee ID", "Name", "Review cycle", "Due date", "Status", "Employee evaluation", "Manager evaluation", "Published", "Acknowledged"],
  },
  PULSE_COVERAGE: {
    title: "Pulse coverage and follow-ups",
    description: "Shared check-ins, acknowledgment and follow-up status.",
    dateLabel: "Check-in date (UTC)",
    resource: "pulse",
    filename: "pulse-coverage.csv",
    columns: ["Employee ID", "Name", "Check-in date (UTC)", "Acknowledgment", "Follow-up due", "Follow-up status"],
  },
} satisfies Record<ReportTemplate, {
  title: string; description: string; dateLabel: string; resource: string | null; filename: string; columns: string[];
}>;

export const reportTemplates = Object.values(ReportTemplate);
export const employeeStatuses = Object.values(EmployeeStatus);
export const reportIntervals = [0, 24, 168] as const;
export const reportFailureLabels: Record<string, string> = {
  ACCESS_CHANGED: "This report is outside your current access.",
  ROW_LIMIT: "Narrow the filters before running this report.",
  RUN_FAILED: "The report could not be generated. Run it again.",
};

export type ReportFilters = {
  template: ReportTemplate;
  department: string | null;
  location: string | null;
  status: EmployeeStatus | null;
  fromDate: Date | null;
  toDate: Date | null;
};

export type ReportFilterInput = Record<keyof ReportFilters, unknown>;
export class ReportInputError extends Error {}

export function reportDay(date: Date | null) {
  return date?.toISOString().slice(0, 10) ?? "";
}

function filterText(value: unknown, label: string) {
  if (value == null || value === "") return null;
  if (typeof value !== "string" || value.trim().length > 100) throw new ReportInputError(`Choose a valid ${label}.`);
  return value.trim() || null;
}

function filterDate(value: unknown, label: string) {
  if (value == null || value === "") return null;
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new ReportInputError(`Enter a valid ${label}.`);
  const date = new Date(`${value}T00:00:00.000Z`);
  if (!Number.isFinite(date.getTime()) || reportDay(date) !== value || value < "0001-01-01") {
    throw new ReportInputError(`Enter a valid ${label}.`);
  }
  return date;
}

export function readReportFilters(input: Partial<ReportFilterInput>): ReportFilters {
  const template = input.template ?? ReportTemplate.EMPLOYEE_ROSTER;
  if (!reportTemplates.includes(template as ReportTemplate)) throw new ReportInputError("Choose a report template.");
  const status = input.status == null || input.status === "" ? null : input.status as EmployeeStatus;
  if (status !== null && !employeeStatuses.includes(status)) throw new ReportInputError("Choose an employee status.");
  const fromDate = filterDate(input.fromDate, "start of the date range");
  const toDate = filterDate(input.toDate, "end of the date range");
  if (fromDate && toDate && fromDate > toDate) throw new ReportInputError("The end of the date range must be on or after its start.");
  return {
    template: template as ReportTemplate,
    department: filterText(input.department, "department"),
    location: filterText(input.location, "location"),
    status, fromDate, toDate,
  };
}

export function reportFilterEntries(filters: ReportFilters) {
  return [
    ["template", filters.template],
    ["department", filters.department ?? ""],
    ["location", filters.location ?? ""],
    ["status", filters.status ?? ""],
    ["fromDate", reportDay(filters.fromDate)],
    ["toDate", reportDay(filters.toDate)],
  ] satisfies [keyof ReportFilters, string][];
}
