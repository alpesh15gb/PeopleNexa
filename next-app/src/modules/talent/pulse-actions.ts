"use server";

import { randomUUID } from "node:crypto";
import { can, hasTenantGrant, workspaceAccessWhere, type WorkspaceContext } from "@/lib/access";
import { parseDay } from "@/modules/workforce/calendar";
import { canReviewDirectReport, canReviewSelf } from "./review-access";
import { canCheckInForSelf, pulseCalendar, pulseFollowUpWhere, pulseReviewerWhere, pulseVisibleWhere } from "./pulse-access";
import { audit, day, ensure, field, option, talentAction, validId, type TalentTransaction } from "./server";

function pulsePaths(slug: string) {
  const base = `/w/${slug}`;
  return { path: `${base}/pulse`, extra: [`${base}/inbox`, `${base}/home`] };
}

async function isReady(tx: TalentTransaction, workspace: WorkspaceContext, employeeId: string, assignment: "EMPLOYEE" | "MANAGER") {
  const member = await tx.membership.findFirst({
    where: { tenantId: workspace.tenant.id, employeeId, ...workspaceAccessWhere,
      user: { legacyLoginDisabled: false }, employee: { legacyAssignment: { isNot: { loginOnly: true } } } },
    select: { role: { select: { grants: { select: { resource: true, action: true, scope: true } } } } },
  });
  return member && (assignment === "EMPLOYEE"
    ? canReviewSelf(member.role.grants, "pulse") : canReviewDirectReport(member.role.grants, "pulse"));
}

export async function addPulseCheckIn(slug: string, targetId: string, scheduled: boolean, expectedVersion: string, form: FormData) {
  const { path, extra } = pulsePaths(slug);
  const params = new URLSearchParams(targetId ? { view: "team", employee: targetId } : scheduled ? {} : { write: "1" });
  return talentAction(slug, "pulse", path, async (tx, workspace) => {
    const self = !targetId;
    const employeeId = self ? workspace.membership.employeeId : targetId;
    ensure(employeeId && validId(employeeId) && (!self || canCheckInForSelf(workspace)), "You need a linked employee account to record your own check-in.");
    const target = await tx.employee.findFirst({
      where: { tenantId: workspace.tenant.id, id: employeeId, status: { not: "INACTIVE" },
        AND: self ? undefined : pulseReviewerWhere(workspace) },
      select: { id: true, managerId: true },
    });
    ensure(target, "Choose an active employee you can review.");
    const visibility = self ? "SHARED" : option(form, "visibility", ["SHARED", "SUPERVISORS"] as const);
    const wins = field(form, "wins", 1500, false);
    const supportNeeded = field(form, "support needed", 1500, false);
    const followUp = field(form, "follow-up", 500, false);
    ensure(wins || supportNeeded || followUp, "Add an update, a support request, or a follow-up.");
    const assignee = field(form, "follow-up owner", 30, false);
    const due = field(form, "follow-up due date", 10, false);
    ensure(visibility === "SHARED" || !(followUp || due || assignee), "Choose shared visibility to assign a follow-up.");
    ensure(followUp || !(due || assignee), "Describe the follow-up or clear the owner and due date.");
    const { today, period } = await pulseCalendar(workspace.tenant.id, tx);
    let followUpAssigneeId = null;
    let followUpDueDate = null;
    if (followUp) {
      ensure(assignee === "EMPLOYEE" || assignee === "MANAGER", "Choose a follow-up owner.");
      followUpAssigneeId = assignee === "EMPLOYEE" ? target.id : target.managerId;
      ensure(followUpAssigneeId && await isReady(tx, workspace, followUpAssigneeId, assignee), "Choose a follow-up owner with active Pulse access.");
      followUpDueDate = parseDay(due);
      ensure(followUpDueDate && followUpDueDate >= today, "Choose a follow-up due date on or after today.");
    }
    let scheduledPeriod = null;
    if (scheduled) {
      ensure(self && period && `${period.version}:${period.start.toISOString()}` === expectedVersion,
        "The check-in period changed. Reload Pulse and open the current check-in.");
      scheduledPeriod = period;
    }
    const [record] = await tx.pulseCheckIn.createManyAndReturn({
      data: { tenantId: workspace.tenant.id, employeeId: target.id, authorId: workspace.user.id, visibility,
        wins, supportNeeded, followUp: followUp || null, followUpAssigneeId, followUpDueDate,
        scheduleVersion: scheduledPeriod?.version, periodStart: scheduledPeriod?.start },
      select: { id: true },
      skipDuplicates: Boolean(scheduledPeriod),
    });
    if (!record) return "Your scheduled check-in is already complete.";
    // Restricted check-in text and subject identities stay out of the general audit log.
    await audit(tx, workspace, "pulse", record.id, "pulse.check-in-created", "A Pulse check-in was recorded.");
    return scheduledPeriod ? "Scheduled check-in completed." : "Check-in saved.";
  }, extra, params);
}

export async function acknowledgePulseCheckIn(slug: string, recordId: string) {
  const { path, extra } = pulsePaths(slug);
  return talentAction(slug, "pulse", path, async (tx, workspace) => {
    ensure(validId(recordId) && canCheckInForSelf(workspace), "This check-in is unavailable.");
    const result = await tx.pulseCheckIn.updateMany({
      where: { AND: [pulseVisibleWhere(workspace)], id: recordId, visibility: "SHARED",
        employeeId: workspace.membership.employeeId!, authorId: { not: workspace.user.id }, acknowledgedAt: null },
      data: { acknowledgedAt: new Date() },
    });
    ensure(result.count === 1, "This shared check-in is unavailable or already acknowledged.");
    await audit(tx, workspace, "pulse", recordId, "pulse.feedback-acknowledged", "Shared Pulse feedback was acknowledged.");
    return "Feedback acknowledged.";
  }, extra);
}

export async function completePulseFollowUp(slug: string, recordId: string) {
  const { path, extra } = pulsePaths(slug);
  return talentAction(slug, "pulse", path, async (tx, workspace) => {
    ensure(validId(recordId), "This follow-up is unavailable.");
    const result = await tx.pulseCheckIn.updateMany({
      where: { AND: [pulseFollowUpWhere(workspace)], id: recordId },
      data: { followUpCompletedAt: new Date() },
    });
    ensure(result.count === 1, "This follow-up is unavailable or already complete.");
    await audit(tx, workspace, "pulse", recordId, "pulse.follow-up-completed", "An assigned Pulse follow-up was completed.");
    return "Follow-up completed.";
  }, extra, new URLSearchParams({ view: "follow-ups" }));
}

export async function savePulseCadence(slug: string, form: FormData) {
  const { path, extra } = pulsePaths(slug);
  return talentAction(slug, "pulse", path, async (tx, workspace) => {
    ensure(hasTenantGrant(workspace, "pulse", "manage") && can(workspace, "pulse", "read"), "You cannot manage Pulse settings.");
    const interval = option(form, "cadence", ["OFF", "7", "14", "28"] as const);
    const intervalDays = interval === "OFF" ? null : Number(interval);
    const startsOn = intervalDays ? day(form, "start date") : null;
    const current = await tx.pulseCadence.findUnique({ where: { tenantId: workspace.tenant.id } });
    if (current && current.intervalDays === intervalDays && current.startsOn?.getTime() === startsOn?.getTime()) {
      return intervalDays ? "The check-in schedule is already active." : "Scheduled check-ins are already off.";
    }
    const values = { intervalDays, startsOn, version: randomUUID() };
    await tx.pulseCadence.upsert({
      where: { tenantId: workspace.tenant.id },
      create: { tenantId: workspace.tenant.id, ...values }, update: values,
    });
    await audit(tx, workspace, "pulse", workspace.tenant.id, "pulse.cadence-changed", "The workspace Pulse check-in schedule changed.");
    return intervalDays ? "Check-in schedule saved." : "Scheduled check-ins are off.";
  }, extra, new URLSearchParams({ view: "settings" }));
}
