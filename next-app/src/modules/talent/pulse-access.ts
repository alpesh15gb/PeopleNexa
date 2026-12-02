import "server-only";

import type { Prisma } from "@prisma/client";
import { can, hasTenantGrant, type WorkspaceContext } from "@/lib/access";
import { db } from "@/lib/db";
import { moduleEmployeeWhere } from "@/lib/module-access";
import { dayMs, parseDay, plusDays } from "@/modules/workforce/calendar";
import { localDate } from "@/modules/workforce/roster-time";
import { canReviewSelf } from "./review-access";
import type { TalentTransaction } from "./server";

export function canCheckInForSelf(workspace: WorkspaceContext) {
  return Boolean(workspace.membership.employeeId
    && !workspace.membership.employee?.legacyAssignment?.loginOnly
    && canReviewSelf(workspace.membership.role.grants, "pulse"));
}

export function canSeePulseTeam(workspace: WorkspaceContext) {
  return hasTenantGrant(workspace, "pulse", "read") || Boolean(workspace.membership.employeeId
    && can(workspace, "pulse", "read")
    && workspace.membership.role.grants.some(({ resource, action, scope }) => resource === "pulse" && action === "read" && scope !== "SELF"));
}

export function pulseReviewerWhere(workspace: WorkspaceContext): Prisma.EmployeeWhereInput {
  return {
    AND: [moduleEmployeeWhere(workspace, "pulse"), moduleEmployeeWhere(workspace, "pulse", "approve")],
    ...(workspace.membership.employeeId ? { id: { not: workspace.membership.employeeId } } : {}),
  };
}

export function pulseVisibleWhere(workspace: WorkspaceContext): Prisma.PulseCheckInWhereInput {
  return {
    tenantId: workspace.tenant.id,
    OR: [
      { visibility: "SHARED", employee: moduleEmployeeWhere(workspace, "pulse") },
      { visibility: "SUPERVISORS", employee: pulseReviewerWhere(workspace) },
    ],
  };
}

export function pulseFollowUpWhere(workspace: WorkspaceContext): Prisma.PulseCheckInWhereInput {
  return {
    AND: [pulseVisibleWhere(workspace)],
    followUpAssigneeId: workspace.membership.employeeId ?? { in: [] },
    followUpCompletedAt: null,
  };
}

export async function pulseCalendar(tenantId: string, store: TalentTransaction = db) {
  const [cadence, settings] = await Promise.all([
    store.pulseCadence.findUnique({ where: { tenantId } }),
    store.organizationSettings.findUnique({ where: { tenantId }, select: { timeZone: true } }),
  ]);
  const timeZone = settings?.timeZone ?? "UTC";
  const today = parseDay(localDate(new Date(), timeZone))!;
  const startsOn = cadence?.startsOn;
  const interval = cadence?.intervalDays;
  if (!cadence || !startsOn || !interval || startsOn > today) return { cadence, timeZone, today, period: null };
  const days = Math.floor((today.getTime() - startsOn.getTime()) / dayMs);
  const start = plusDays(startsOn, days - days % interval);
  const period = { start, end: plusDays(start, interval - 1), version: cadence.version };
  return { cadence, timeZone, today, period };
}

export function scheduledPulseCheckIn(store: TalentTransaction, tenantId: string, employeeId: string, period: { start: Date; version: string }) {
  return store.pulseCheckIn.findUnique({
    where: { tenantId_employeeId_scheduleVersion_periodStart: {
      tenantId, employeeId, scheduleVersion: period.version, periodStart: period.start,
    } },
    select: { id: true },
  });
}

export async function pulseInbox(workspace: WorkspaceContext) {
  if (!can(workspace, "pulse", "read") || !workspace.membership.employeeId) return { checkIn: 0, followUps: 0 };
  const employeeId = workspace.membership.employeeId;
  const tenantId = workspace.tenant.id;
  const [calendar, followUps] = await Promise.all([
    canCheckInForSelf(workspace) ? pulseCalendar(tenantId) : null,
    db.pulseCheckIn.count({ where: pulseFollowUpWhere(workspace) }),
  ]);
  const period = calendar?.period;
  const checkIn = period && !await scheduledPulseCheckIn(db, tenantId, employeeId, period) ? 1 : 0;
  return { checkIn, followUps };
}
