"use server";

import { db } from "@/lib/db";
import { can, hasTenantGrant } from "@/lib/access";
import { audit, checkChanged, FormError, formAction, idField, requireManage, textField, versionField } from "./shared";

export async function createFeedback(slug: string, form: FormData) {
  await formAction(slug, "voice", "voice", async (workspace) => {
    const subject = textField(form, "subject", 100);
    const body = textField(form, "details", 5000);
    const anonymous = form.get("anonymous") === "on";
    const command = textField(form, "command", 10);
    if (!["draft", "submit"].includes(command) || (anonymous && command !== "submit")) {
      throw new FormError("Submit anonymous feedback directly.");
    }
    await db.feedbackSubmission.create({ data: {
      tenantId: workspace.tenant.id, authorId: anonymous ? null : workspace.user.id,
      subject, body, anonymous, state: command === "submit" ? "SUBMITTED" : "DRAFT",
    } });
    return anonymous ? "anonymous" : command === "submit" ? "feedback-sent" : "feedback-draft";
  });
}

export async function updateFeedback(slug: string, form: FormData) {
  await formAction(slug, "voice", "voice", async (workspace) => {
    const id = idField(form);
    const version = versionField(form);
    const command = textField(form, "command", 12);
    const tenantId = workspace.tenant.id;
    await db.$transaction(async (tx) => {
      if (command === "submit") {
        checkChanged((await tx.feedbackSubmission.updateMany({
          where: { id, tenantId, version, authorId: workspace.user.id, state: "DRAFT" },
          data: { subject: textField(form, "subject", 100), body: textField(form, "details", 5000), state: "SUBMITTED", version: { increment: 1 } },
        })).count);
        return;
      }
      requireManage(workspace, "voice");
      if (command !== "review" && command !== "resolve") throw new FormError("Choose a valid feedback action.");
      checkChanged((await tx.feedbackSubmission.updateMany({
        where: { id, tenantId, version, state: command === "review" ? "SUBMITTED" : "IN_REVIEW" },
        data: { state: command === "review" ? "IN_REVIEW" : "RESOLVED", version: { increment: 1 } },
      })).count);
      await tx.auditEvent.create({ data: audit(workspace, "EMPLOYEE_VOICE", id, command.toUpperCase(), "Updated confidential feedback status.") });
    });
  });
}

export async function createCase(slug: string, form: FormData) {
  await formAction(slug, "discipline", "discipline", async (workspace) => {
    requireManage(workspace, "discipline");
    const employeeId = idField(form, "employee");
    const investigatorId = idField(form, "investigator");
    const tenantId = workspace.tenant.id;
    await db.$transaction(async (tx) => {
      const [employee, investigator] = await Promise.all([
        tx.employee.findFirst({ where: { id: employeeId, tenantId }, select: { id: true } }),
        tx.membership.findFirst({ where: {
          tenantId, userId: investigatorId, role: { grants: { some: { resource: "discipline", action: "approve" } } },
        }, select: { id: true, employeeId: true } }),
      ]);
      if (!employee || !investigator || investigator.employeeId === employeeId) throw new FormError("Choose an eligible investigator and employee.");
      const record = await tx.disciplineCase.create({ data: {
        tenantId, employeeId, investigatorId, title: textField(form, "title", 140), intake: textField(form, "intake", 5000),
      } });
      await tx.auditEvent.create({ data: audit(workspace, "DISCIPLINE_CASE", record.id, "CREATE", "Opened a restricted case.") });
    });
  });
}

const manageCases: Record<string, { from: string[]; to: string; field?: "decision" }> = {
  start: { from: ["OPEN"], to: "INVESTIGATING" },
  issue: { from: ["INVESTIGATED", "APPEALED"], to: "ACTION_ISSUED", field: "decision" },
  close: { from: ["ACKNOWLEDGED", "APPEALED"], to: "CLOSED" },
};

export async function updateCase(slug: string, form: FormData) {
  await formAction(slug, "discipline", "discipline", async (workspace) => {
    const id = idField(form);
    const version = versionField(form);
    const command = textField(form, "command", 20);
    const tenantId = workspace.tenant.id;
    const scope = { tenantId, id, version };
    await db.$transaction(async (tx) => {
      const record = await tx.disciplineCase.findFirst({ where: scope, select: { employeeId: true, investigatorId: true, state: true } });
      if (!record) throw new FormError("The record changed. Reload it and try again.");
      let data;
      if (command === "acknowledge" || command === "appeal") {
        if (record.employeeId !== workspace.membership.employeeId || record.state !== "ACTION_ISSUED") throw new FormError("This action is unavailable.");
        data = command === "acknowledge" ? { state: "ACKNOWLEDGED" } : { state: "APPEALED", appeal: textField(form, "notes", 5000) };
      } else if (command === "findings") {
        const assigned = record.investigatorId === workspace.user.id && can(workspace, "discipline", "approve");
        if ((!assigned && !hasTenantGrant(workspace, "discipline", "manage")) || record.state !== "INVESTIGATING") throw new FormError("This action is unavailable.");
        data = { state: "INVESTIGATED", findings: textField(form, "notes", 5000) };
      } else {
        requireManage(workspace, "discipline");
        const next = manageCases[command];
        if (!next?.from.includes(record.state)) throw new FormError("This case is no longer in the required state.");
        data = { state: next.to, ...(next.field ? { [next.field]: textField(form, "notes", 5000) } : {}) };
      }
      checkChanged((await tx.disciplineCase.updateMany({ where: scope, data: { ...data, version: { increment: 1 } } })).count);
      await tx.auditEvent.create({ data: audit(workspace, "DISCIPLINE_CASE", id, command.toUpperCase(), "Updated restricted case status.") });
    });
  });
}
