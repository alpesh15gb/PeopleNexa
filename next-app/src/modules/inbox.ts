import "server-only";
import { can, hasTenantGrant, type WorkspaceContext } from "@/lib/access";
import { db } from "@/lib/db";
import { formalReviewInbox } from "@/modules/talent/formal-review-queue";
import { goalReviewerIds } from "@/modules/talent/goal-queue";
import { pulseInbox } from "@/modules/talent/pulse-access";
import { canManage, readStaff } from "@/modules/workforce/common";
import { hasSupervisorGrant } from "@/modules/workforce/request-routing";
import { requestQueueScope } from "@/modules/workforce/request-queue";
import { pendingAttendanceReview, pendingLeaveReview, reviewQueueHref, workforceReviewStaff } from "@/modules/workforce/review-queue";
import { timesheetReviewCount } from "@/modules/workforce/timesheet-queue";

export type InboxEntry = { kind: "review" | "task"; label: string; href: string; count: number };

async function requestInboxCount(workspace: WorkspaceContext) {
  const canOpenRequests = can(workspace, "requests", "read") || canManage(workspace, "requests");
  if (!canOpenRequests || !hasSupervisorGrant(workspace)) return 0;
  const staff = await readStaff(workspace, "requests");
  return db.serviceRequest.count({ where: requestQueueScope(workspace, staff, true) });
}

export async function workspaceInbox(workspace: WorkspaceContext): Promise<InboxEntry[]> {
  const tenantId = workspace.tenant.id;
  const employeeId = workspace.membership.employeeId;
  const [leaveStaff, attendanceStaff, goalStaff] = await Promise.all([
    workforceReviewStaff(workspace, "leave"), workforceReviewStaff(workspace, "attendance"), goalReviewerIds(workspace),
  ]);
  const [leaveCount, requestCount, timeCount, attendanceCount, goalCount, onboardingCount, trainingCount, appCount, pulse, performance] = await Promise.all([
    leaveStaff.length ? db.leaveRequest.count({ where: pendingLeaveReview(tenantId, leaveStaff) }) : 0,
    requestInboxCount(workspace),
    timesheetReviewCount(workspace),
    attendanceStaff.length ? db.attendanceSheet.count({ where: pendingAttendanceReview(tenantId, attendanceStaff) }) : 0,
    goalStaff?.length ? db.goal.count({
      where: { tenantId, state: "PENDING", employeeId: { in: goalStaff } },
    }) : 0,
    employeeId && can(workspace, "onboarding", "read") ? db.onboardingTask.count({ where: { tenantId, assigneeId: employeeId, state: { not: "COMPLETE" } } }) : 0,
    employeeId && can(workspace, "training", "read") ? db.trainingAssignment.count({ where: { tenantId, employeeId, completedAt: null, session: { state: { not: "DRAFT" } } } }) : 0,
    hasTenantGrant(workspace, "apps", "manage") ? db.appRecord.count({ where: { tenantId, state: "PENDING" } }) : 0,
    pulseInbox(workspace),
    formalReviewInbox(workspace),
  ]);
  const base = `/w/${workspace.tenant.slug}`;
  const entries: InboxEntry[] = [
    { kind: "review", label: "Leave requests to review", href: reviewQueueHref(`${base}/leave`), count: leaveCount },
    { kind: "review", label: "Service requests needing your action", href: `${base}/requests?review=1`, count: requestCount },
    { kind: "review", label: "Timesheets to review", href: `${base}/time?queue=review`, count: timeCount },
    { kind: "review", label: "Attendance sheets to review", href: reviewQueueHref(`${base}/attendance`), count: attendanceCount },
    { kind: "review", label: "Goals and objectives to review", href: `${base}/goals?queue=review`, count: goalCount },
    { kind: "task", label: "Your onboarding tasks", href: `${base}/onboarding`, count: onboardingCount },
    { kind: "task", label: "Your training assignments", href: `${base}/learning`, count: trainingCount },
    { kind: "review", label: "App submissions to review", href: `${base}/apps`, count: appCount },
    { kind: "task", label: "Scheduled Pulse check-in", href: `${base}/pulse`, count: pulse.checkIn },
    { kind: "task", label: "Your Pulse follow-ups", href: `${base}/pulse?view=follow-ups`, count: pulse.followUps },
    ...performance,
  ];
  return entries.filter(({ count }) => count > 0);
}
