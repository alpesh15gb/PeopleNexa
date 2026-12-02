import { ReportTemplate, type Prisma } from "@prisma/client";
import { can, hasTenantGrant, type WorkspaceContext } from "@/lib/access";
import { moduleEmployeeWhere } from "@/lib/module-access";
import { canReviewSelf } from "@/modules/talent/review-access";
import { reportCatalog, reportDay, type ReportFilters } from "./report-catalog";

type ReportReader = Pick<Prisma.TransactionClient, "employee" | "goal" | "talentReview" | "pulseCheckIn">;
type ReportRow = { id: string; employeeId: string; values: string[] };
type CapturedRows = { employeeIds: string[]; recordIds: string[] };

export const reportRowLimit = 5000;
export class ReportLimitError extends Error {}

export function canReadReport(workspace: WorkspaceContext, template: ReportTemplate) {
  const resource = reportCatalog[template].resource;
  return can(workspace, "reports", "read") && (!resource || can(workspace, resource, "read"));
}

export function reportEmployeeScope(workspace: WorkspaceContext, template: ReportTemplate): Prisma.EmployeeWhereInput {
  const resource = reportCatalog[template].resource;
  const reports = moduleEmployeeWhere(workspace, "reports");
  return resource ? { AND: [reports, moduleEmployeeWhere(workspace, resource)] } : reports;
}

const staffSelect = { id: true, employeeNumber: true, firstName: true, lastName: true } as const;
const staffOrder = [{ lastName: "asc" }, { firstName: "asc" }, { id: "asc" }] satisfies Prisma.EmployeeOrderByWithRelationInput[];
type Staff = Prisma.EmployeeGetPayload<{ select: typeof staffSelect }>;

function staffCells(staff: Staff) {
  return [staff.employeeNumber, `${staff.firstName} ${staff.lastName}`];
}

function dateRange({ fromDate, toDate }: ReportFilters) {
  return fromDate || toDate ? { gte: fromDate ?? undefined, lte: toDate ?? undefined } : undefined;
}

function employeeCriteria(workspace: WorkspaceContext, filters: ReportFilters, employeeIds?: string[]): Prisma.EmployeeWhereInput {
  return {
    AND: [
      reportEmployeeScope(workspace, filters.template),
      { department: filters.department ?? undefined, location: filters.location ?? undefined, status: filters.status ?? undefined },
      ...(employeeIds ? [{ id: { in: employeeIds } }] : []),
    ],
  };
}

function row(id: string, staff: Staff, ...cells: string[]): ReportRow {
  return { id, employeeId: staff.id, values: [...staffCells(staff), ...cells] };
}

export async function readReportRows(
  db: ReportReader, workspace: WorkspaceContext, filters: ReportFilters, take: number, captured?: CapturedRows,
) {
  if (!canReadReport(workspace, filters.template)) return [];
  const employeeWhere = employeeCriteria(workspace, filters, captured?.employeeIds);
  const days = dateRange(filters);
  if (filters.template === ReportTemplate.EMPLOYEE_ROSTER) {
    const people = await db.employee.findMany({
      where: { ...employeeWhere, startDate: days },
      select: { ...staffSelect, jobTitle: true, department: true, location: true, status: true, startDate: true },
      orderBy: staffOrder, take,
    });
    return people.map((person) => row(
      person.id, person, person.jobTitle, person.department, person.location, person.status, reportDay(person.startDate),
    ));
  }

  const staff = await db.employee.findMany({ where: employeeWhere, select: staffSelect, take: reportRowLimit + 1 });
  if (staff.length > reportRowLimit) throw new ReportLimitError();
  if (!staff.length) return [];
  const people = new Map(staff.map((person) => [person.id, person]));
  const tenantId = workspace.tenant.id;
  const recordedScope = { tenantId, employeeId: { in: [...people.keys()] }, id: captured ? { in: captured.recordIds } : undefined };
  const today = reportDay(new Date());

  switch (filters.template) {
    case ReportTemplate.GOALS_OKRS: {
      const goals = await db.goal.findMany({
        where: { ...recordedScope, state: { not: "DRAFT" }, dueDate: days },
        select: { id: true, employeeId: true, title: true, isObjective: true, dueDate: true, state: true, progress: true,
          _count: { select: { keyResults: true } } },
        orderBy: [{ dueDate: "asc" }, { id: "asc" }], take,
      });
      return goals.map((goal) => row(
        goal.id, people.get(goal.employeeId)!, goal.title, goal.isObjective ? "Objective" : "Goal",
        reportDay(goal.dueDate), goal.state, String(goal.progress), String(goal._count.keyResults),
      ));
    }
    case ReportTemplate.FORMAL_REVIEWS: {
      const actor = workspace.membership.employeeId;
      const own = actor && canReviewSelf(workspace.membership.role.grants, "performance") ? [{ employeeId: actor }] : [];
      const team = actor ? [{ managerId: actor, employeeId: { not: actor } }] : [];
      const assignments = await db.talentReview.findMany({
        where: {
          ...recordedScope,
          cycle: { kind: "PERFORMANCE", state: { not: "DRAFT" }, dueDate: days },
          ...(hasTenantGrant(workspace, "performance", "manage") ? {} : { OR: [...own, ...team] }),
        },
        select: {
          id: true, employeeId: true, managerId: true, completedAt: true,
          formalState: { select: { publishedAt: true, acknowledgedAt: true, cancelledAt: true } },
          cycle: { select: { name: true, dueDate: true, state: true } },
          responses: { where: { submittedAt: { not: null } }, select: { evaluator: true } },
        },
        orderBy: [{ cycle: { dueDate: "asc" } }, { id: "asc" }], take,
      });
      return assignments.map((review) => {
        const selfSubmitted = review.responses.some(({ evaluator }) => evaluator === "EMPLOYEE");
        const managerSubmitted = review.responses.some(({ evaluator }) => evaluator === "MANAGER");
        const { publishedAt = null, acknowledgedAt = null, cancelledAt = null } = review.formalState ?? {};
        const status = cancelledAt ? "Cancelled" : acknowledgedAt ? "Acknowledged" :
          publishedAt ? "Published" : review.completedAt ? "Ready to publish" : review.cycle.state === "CLOSED" ? "Closed" :
          reportDay(review.cycle.dueDate) < today ? "Overdue" : "In progress";
        return row(
          review.id, people.get(review.employeeId)!, review.cycle.name, reportDay(review.cycle.dueDate), status,
          selfSubmitted ? "Submitted" : "Pending", review.managerId ? (managerSubmitted ? "Submitted" : "Pending") : "",
          reportDay(publishedAt), reportDay(acknowledgedAt),
        );
      });
    }
    case ReportTemplate.PULSE_COVERAGE: {
      const upper = filters.toDate ? new Date(filters.toDate.getTime() + 86_400_000) : undefined;
      const checkIns = await db.pulseCheckIn.findMany({
        where: {
          ...recordedScope, visibility: "SHARED",
          createdAt: filters.fromDate || upper ? { gte: filters.fromDate ?? undefined, lt: upper } : undefined,
        },
        select: { id: true, employeeId: true, createdAt: true, acknowledgedAt: true,
          followUpAssigneeId: true, followUpDueDate: true, followUpCompletedAt: true },
        orderBy: [{ createdAt: "desc" }, { id: "asc" }], take,
      });
      return checkIns.map((checkIn) => {
        const due = reportDay(checkIn.followUpDueDate);
        const followUp = checkIn.followUpCompletedAt ? "Complete" : due && due < today ? "Overdue" :
          checkIn.followUpAssigneeId || due ? "Open" : "";
        return row(
          checkIn.id, people.get(checkIn.employeeId)!, reportDay(checkIn.createdAt),
          checkIn.acknowledgedAt ? "Acknowledged" : "Pending", due, followUp,
        );
      });
    }
  }
}

export async function canDownloadReport(
  db: ReportReader, workspace: WorkspaceContext, template: ReportTemplate, captured: CapturedRows,
) {
  if (!canReadReport(workspace, template) || captured.employeeIds.length > reportRowLimit || captured.recordIds.length > reportRowLimit) {
    return false;
  }
  if (template === ReportTemplate.EMPLOYEE_ROSTER) {
    const count = await db.employee.count({ where: { AND: [reportEmployeeScope(workspace, template), { id: { in: captured.employeeIds } }] } });
    return count === captured.employeeIds.length;
  }
  const rows = await readReportRows(db, workspace, {
    template, department: null, location: null, status: null, fromDate: null, toDate: null,
  }, captured.recordIds.length || 1, captured);
  return rows.length === captured.recordIds.length && new Set(rows.map(({ employeeId }) => employeeId)).size === captured.employeeIds.length;
}
