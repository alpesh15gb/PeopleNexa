import "server-only";
import { can, hasTenantGrant, type WorkspaceContext } from "@/lib/access";
import { db } from "@/lib/db";
import { moduleEmployeeWhere } from "@/lib/module-access";
import { canManage, readStaff } from "@/modules/workforce/common";
import { hasSupervisorGrant } from "@/modules/workforce/request-routing";
import { requestQueueScope } from "@/modules/workforce/request-queue";

async function reviewScope(workspace: WorkspaceContext, resource: string) {
  if (!can(workspace, resource, "approve")) return null;
  if (hasTenantGrant(workspace, resource, "approve")) return {};
  const visible = await db.employee.findMany({ where: moduleEmployeeWhere(workspace, resource, "approve"), select: { id: true } });
  return { employeeId: { in: visible.map(({ id }) => id) } };
}

async function requestInboxCount(workspace: WorkspaceContext) {
  const canOpenRequests = can(workspace, "requests", "read") || canManage(workspace, "requests");
  if (!canOpenRequests || !hasSupervisorGrant(workspace)) return 0;
  const staff = await readStaff(workspace, "requests");
  return db.serviceRequest.count({ where: requestQueueScope(workspace, staff, true) });
}

export async function workspaceInbox(workspace: WorkspaceContext) {
  const tenantId = workspace.tenant.id;
  const employeeId = workspace.membership.employeeId;
  const [leave, time, attendance, goals] = await Promise.all(
    ["leave", "time", "attendance", "goals"].map((resource) => reviewScope(workspace, resource)),
  );
  const [leaveCount, requestCount, timeCount, attendanceCount, goalCount, onboardingCount, trainingCount, appCount] = await Promise.all([
    leave ? db.leaveRequest.count({ where: { tenantId, ...leave, state: "PENDING" } }) : 0,
    requestInboxCount(workspace),
    time ? db.timesheet.count({ where: { tenantId, ...time, state: "SUBMITTED" } }) : 0,
    attendance ? db.attendanceSheet.count({ where: { tenantId, ...attendance, state: "SUBMITTED" } }) : 0,
    goals && can(workspace, "goals", "read") ? db.goal.count({
      where: { tenantId, state: "PENDING", AND: [goals, ...(employeeId ? [{ employeeId: { not: employeeId } }] : [])] },
    }) : 0,
    employeeId && can(workspace, "onboarding", "read") ? db.onboardingTask.count({ where: { tenantId, assigneeId: employeeId, state: { not: "COMPLETE" } } }) : 0,
    employeeId && can(workspace, "training", "read") ? db.trainingAssignment.count({ where: { tenantId, employeeId, completedAt: null, session: { state: { not: "DRAFT" } } } }) : 0,
    hasTenantGrant(workspace, "apps", "manage") ? db.appRecord.count({ where: { tenantId, state: "PENDING" } }) : 0,
  ]);
  const base = `/w/${workspace.tenant.slug}`;
  return [
    { label: "Leave requests to review", href: `${base}/leave`, count: leaveCount },
    { label: "Service requests needing your action", href: `${base}/requests?review=1`, count: requestCount },
    { label: "Timesheets to review", href: `${base}/time`, count: timeCount },
    { label: "Attendance sheets to review", href: `${base}/attendance`, count: attendanceCount },
    { label: "Goals and objectives to review", href: `${base}/goals`, count: goalCount },
    { label: "Your onboarding tasks", href: `${base}/onboarding`, count: onboardingCount },
    { label: "Your training assignments", href: `${base}/learning`, count: trainingCount },
    { label: "App submissions to review", href: `${base}/apps`, count: appCount },
  ].filter(({ count }) => count > 0);
}
