"use server";

import type { Prisma } from "@prisma/client";
import { audit, bounded, canManage, check, field, numeric, ownEmployee, recordId, requiredPerson, runCommand, type FormResult } from "./common";
import { approvalLabel, approvalStages, requestPermissions } from "./request-routing";

const tenantApprovalGrant = {
  resource: "requests", scope: "ALL", action: { in: ["manage", "approve"] },
} satisfies Prisma.RoleGrantWhereInput;
const supervisorGrant = {
  OR: [tenantApprovalGrant, { resource: "requests", action: "approve", scope: "DIRECT_REPORTS" }],
} satisfies Prisma.RoleGrantWhereInput;

export async function createRequestType(slug: string, _state: FormResult, form: FormData) {
  return runCommand(slug, "requests", async (tx, context) => {
    check(canManage(context, "requests"), "You cannot configure request types.");
    const kind = field(form, "kind");
    check(kind === "GENERAL" || kind === "HIRING", "Choose a request category.");
    const stages = form.has("approvalStages")
      ? numeric(form, "approvalStages", "approval stages", 0, 2)
      : form.get("requiresApproval") === "on" ? 1 : 0;
    const type = await tx.requestType.create({ data: {
      tenantId: context.tenant.id,
      kind,
      name: bounded(form, "name", "a type name", 100),
      instructions: bounded(form, "instructions", "instructions", 1000, false),
      approvalStages: stages,
      requiresApproval: stages > 0,
    } });
    await audit(tx, context, "RequestType", type.id, "create", "Request type created");
    return "Request type added.";
  });
}

export async function updateRequestRoute(slug: string, id: string, _state: FormResult, form: FormData) {
  return runCommand(slug, "requests", async (tx, context) => {
    check(canManage(context, "requests"), "You cannot configure request types.");
    const stages = numeric(form, "approvalStages", "approval stages", 0, 2);
    const type = await tx.requestType.updateMany({ where: { tenantId: context.tenant.id, id },
      data: { approvalStages: stages, requiresApproval: stages > 0 } });
    check(type.count === 1, "Request type unavailable.");
    await audit(tx, context, "RequestType", id, "configure_approval", `Approval route updated. ${approvalLabel(stages)}.`);
    return "Approval route updated for new requests.";
  });
}

export async function submitServiceRequest(slug: string, _state: FormResult, form: FormData) {
  return runCommand(slug, "requests", async (tx, context) => {
    const employee = await requiredPerson(tx, context, ownEmployee(context, "requests"));
    const tenantId = context.tenant.id;
    const type = await tx.requestType.findFirst({ where: { tenantId, id: recordId(form, "typeId"), active: true } });
    check(type, "Choose an active request type.");
    const stages = approvalStages(type);
    if (stages === 2) {
      check(employee.managerId, "This request type requires an assigned supervisor. Ask your administrator to update your profile.");
      const supervisor = await tx.membership.findFirst({
        where: { tenantId, employeeId: employee.managerId, role: { grants: { some: supervisorGrant } } },
        select: { userId: true },
      });
      check(supervisor, "Your supervisor needs Request Desk approval access before you can submit this type.");
      const tenantApprover = await tx.membership.findFirst({
        where: { tenantId, userId: { notIn: [context.user.id, supervisor.userId] }, role: { grants: { some: tenantApprovalGrant } } },
        select: { id: true },
      });
      check(tenantApprover, "This request type requires a separate tenant approver. Contact your administrator.");
    }
    const item = await tx.serviceRequest.create({ data: {
      tenantId, employeeId: employee.id, assignedToId: employee.managerId, typeId: type.id,
      requiresApproval: stages > 0, approvalStages: stages, state: "PENDING",
      subject: bounded(form, "subject", "a subject", 150),
      details: bounded(form, "details", "request details", 4000),
      events: { create: { state: "PENDING", actorId: context.user.id, note: stages === 2
        ? "Request submitted for supervisor approval." : "Request submitted." } },
    } });
    await audit(tx, context, "ServiceRequest", item.id, "submit", "Service request submitted");
    return stages === 2 ? "Request submitted for supervisor approval." : stages
      ? "Request submitted for review." : "Request submitted for processing.";
  });
}

export async function changeRequest(
  slug: string, id: string, intent: "approve" | "reject" | "complete" | "withdraw" | "note",
  _state: FormResult, form: FormData,
) {
  return runCommand(slug, "requests", async (tx, context) => {
    const tenantId = context.tenant.id;
    const request = await tx.serviceRequest.findFirst({ where: { tenantId, id } });
    check(request, "Request unavailable.");
    const employee = await requiredPerson(tx, context, request.employeeId);
    const permissions = requestPermissions(context, employee, request);
    const note = bounded(form, "note", "a note", 1000, intent === "note" || intent === "reject");
    let state = request.state;
    let approvedStages = request.approvedStages;
    let firstApproverId = request.firstApproverId;
    let updateText: string;
    switch (intent) {
      case "approve":
        check(permissions.approve, "You cannot approve this request at its current stage.");
        approvedStages++;
        if (approvedStages === 1) firstApproverId = context.user.id;
        state = approvedStages === permissions.stages ? "APPROVED" : "PENDING";
        updateText = state === "PENDING" ? "Supervisor approved. Awaiting tenant approval." : "Request approved.";
        break;
      case "reject":
        check(permissions.reject, "You cannot reject this request at its current stage.");
        state = "REJECTED";
        updateText = "Request rejected.";
        break;
      case "complete":
        check(permissions.complete, "You cannot complete this request at its current stage.");
        state = "COMPLETED";
        updateText = "Request completed.";
        break;
      case "withdraw":
        check(permissions.withdraw, "Only the requester can withdraw an open request.");
        state = "WITHDRAWN";
        updateText = "Request withdrawn.";
        break;
      case "note":
        check(permissions.note, "This request is closed or outside your scope.");
        updateText = "Note added.";
    }
    if (intent !== "note") {
      const changed = await tx.serviceRequest.updateMany({
        where: { tenantId, id, state: request.state, approvedStages: request.approvedStages },
        data: { state, approvedStages, firstApproverId },
      });
      check(changed.count === 1, "This request changed. Reload and try again.");
    }
    const eventNote = intent === "note" ? note : note ? `${updateText} ${note}` : updateText;
    await tx.requestEvent.create({ data: { tenantId, requestId: id, actorId: context.user.id, state, note: eventNote } });
    await audit(tx, context, "ServiceRequest", id, intent, updateText);
    return updateText;
  });
}
