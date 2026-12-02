"use server";

import { workspaceTimeZone } from "@/lib/time-zone";

import { audit, ensure, field, idField, instant, integer, lines, manage, option, readLines, talentAction, tenantPerson, validId } from "./server";

export async function createOnboardingTemplate(slug: string, form: FormData) {
  await talentAction(slug, "onboarding", `/w/${slug}/onboarding`, async (tx, ws) => {
    manage(ws, "onboarding");
    const tenantId = ws.tenant.id;
    const name = field(form, "template name");
    const kind = option(form, "event type", ["PREBOARDING", "ONBOARDING", "OFFBOARDING"] as const);
    const taskNames = lines(form, "checklist");
    const last = await tx.onboardingTemplateVersion.findFirst({ where: { tenantId, name, kind }, orderBy: { version: "desc" }, select: { version: true } });
    const template = await tx.onboardingTemplateVersion.create({ data: { tenantId, kind, name, taskNames, version: (last?.version ?? 0) + 1 } });
    await audit(tx, ws, "OnboardingTemplate", template.id, "CREATE_VERSION", `Saved checklist ${name} version ${template.version}.`);
    return "Checklist template saved.";
  });
}

export async function createOnboardingEvent(slug: string, form: FormData) {
  await talentAction(slug, "onboarding", `/w/${slug}/onboarding`, async (tx, ws) => {
    manage(ws, "onboarding");
    const tenantId = ws.tenant.id;
    const employeeId = idField(form, "employee")!;
    await tenantPerson(tx, ws, employeeId);
    const delegate = idField(form, "assignee", false);
    if (delegate) await tenantPerson(tx, ws, delegate);
    const templateId = idField(form, "checklist template");
    const template = await tx.onboardingTemplateVersion.findFirst({ where: { tenantId, id: templateId! } });
    ensure(template, "Select a checklist from this workspace.");
    const event = await tx.onboardingCase.create({ data: {
      tenantId, employeeId, templateId: template.id, title: field(form, "event name"), kind: template.kind,
      tasks: { create: readLines(template.taskNames).map((title, position) => ({ title, position, assigneeId: delegate ?? employeeId })) },
    } });
    await audit(tx, ws, "OnboardingCase", event.id, "CREATE", `Opened a ${template.kind.toLowerCase()} event.`);
    return "Event created and tasks assigned.";
  });
}

export async function updateOnboardingTask(slug: string, taskId: string, form: FormData) {
  await talentAction(slug, "onboarding", `/w/${slug}/onboarding`, async (tx, ws) => {
    const tenantId = ws.tenant.id;
    ensure(validId(taskId), "Invalid task.");
    const task = await tx.onboardingTask.findFirst({ where: { tenantId, id: taskId }, select: { id: true, caseId: true, assigneeId: true, state: true } });
    ensure(task, "Task not found.");
    const actorIsAssignee = task.assigneeId && task.assigneeId === ws.membership.employeeId;
    if (!actorIsAssignee) manage(ws, "onboarding");
    const state = option(form, "task status", ["INCOMPLETE", "ON_HOLD", "COMPLETE"] as const);
    const previous = option(form, "previous status", ["INCOMPLETE", "ON_HOLD", "COMPLETE"] as const);
    ensure(task.state === previous && task.state !== "COMPLETE", "This task is complete or has been updated.");
    await tx.onboardingTask.update({
      where: { id: taskId, tenantId, state: previous },
      data: { state, note: field(form, "task note", 1000, false) },
    });
    const open = await tx.onboardingTask.count({ where: { tenantId, caseId: task.caseId, state: { not: "COMPLETE" } } });
    if (!open) await tx.onboardingCase.update({ where: { id: task.caseId, tenantId }, data: { completedAt: new Date() } });
    await audit(tx, ws, "OnboardingCase", task.caseId, "TASK_UPDATE", `Updated an event task to ${state.toLowerCase().replaceAll("_", " ")}.`);
    return "Task updated.";
  });
}

export async function createCourse(slug: string, form: FormData) {
  await talentAction(slug, "training", `/w/${slug}/learning`, async (tx, ws) => {
    manage(ws, "training");
    const course = await tx.course.create({ data: { tenantId: ws.tenant.id, title: field(form, "course name"), description: field(form, "course description", 1500) } });
    await audit(tx, ws, "Course", course.id, "CREATE", `Created the course ${course.title}.`);
    return "Course created.";
  });
}

export async function createTrainingSession(slug: string, form: FormData) {
  await talentAction(slug, "training", `/w/${slug}/learning`, async (tx, ws) => {
    manage(ws, "training");
    const tenantId = ws.tenant.id;
    const courseId = idField(form, "course")!;
    ensure(await tx.course.findFirst({ where: { tenantId, id: courseId }, select: { id: true } }), "Choose a course from this workspace.");
    const trainerId = idField(form, "trainer", false);
    if (trainerId) await tenantPerson(tx, ws, trainerId);
    const zone = await workspaceTimeZone(tenantId);
    const startsAt = instant(form, "start time", zone);
    const endsAt = instant(form, "end time", zone);
    ensure(startsAt < endsAt, "End time must follow the start time.");
    const session = await tx.trainingSession.create({ data: {
      tenantId, trainerId, courseId, startsAt, endsAt, title: field(form, "session name"), location: field(form, "location"),
    } });
    await audit(tx, ws, "TrainingSession", session.id, "CREATE", `Created the training session ${session.title}.`);
    return "Training session created as a draft.";
  });
}

export async function assignTraining(slug: string, sessionId: string, form: FormData) {
  await talentAction(slug, "training", `/w/${slug}/learning`, async (tx, ws) => {
    manage(ws, "training");
    const tenantId = ws.tenant.id;
    ensure(validId(sessionId), "Invalid session.");
    const session = await tx.trainingSession.findFirst({ where: { tenantId, id: sessionId, state: { not: "CLOSED" } }, select: { id: true } });
    ensure(session, "That training session is unavailable.");
    const employeeId = idField(form, "participant", false);
    const department = field(form, "department", 120, false);
    ensure(Boolean(employeeId) !== Boolean(department), "Select either one employee or a department.");
    const staff = await tx.employee.findMany({ where: { tenantId, status: "ACTIVE", ...(employeeId ? { id: employeeId } : { department }) }, select: { id: true } });
    ensure(staff.length > 0, "No active employees match that selection.");
    const added = await tx.trainingAssignment.createMany({ data: staff.map((person) => ({ tenantId, sessionId, employeeId: person.id })), skipDuplicates: true });
    if (added.count) await audit(tx, ws, "TrainingSession", sessionId, "PARTICIPANTS_ADD", `Assigned ${added.count} employee(s) to training.`);
    return added.count ? `${added.count} participant(s) added.` : "The selected employees are already assigned.";
  });
}

export async function publishTraining(slug: string, sessionId: string, form: FormData) {
  await talentAction(slug, "training", `/w/${slug}/learning`, async (tx, ws) => {
    manage(ws, "training");
    ensure(validId(sessionId), "Invalid session.");
    const tenantId = ws.tenant.id;
    const target = option(form, "session action", ["PUBLISH", "CLOSE"] as const);
    const update = await tx.trainingSession.updateMany({
      where: { tenantId, id: sessionId, state: target === "PUBLISH" ? "DRAFT" : "PUBLISHED" },
      data: { state: target === "PUBLISH" ? "PUBLISHED" : "CLOSED" },
    });
    ensure(update.count === 1, "The session is no longer in the expected state.");
    await audit(tx, ws, "TrainingSession", sessionId, target, `${target === "PUBLISH" ? "Published" : "Closed"} a training session.`);
    return target === "PUBLISH" ? "Session published." : "Session closed.";
  });
}

export async function completeTraining(slug: string, assignmentId: string, form: FormData) {
  await talentAction(slug, "training", `/w/${slug}/learning`, async (tx, ws) => {
    const tenantId = ws.tenant.id;
    const employeeId = ws.membership.employeeId;
    ensure(employeeId && validId(assignmentId), "That training assignment is unavailable.");
    const task = await tx.trainingAssignment.findFirst({
      where: { tenantId, id: assignmentId, employeeId, session: { state: { not: "DRAFT" } } },
      select: { id: true, confirmedAt: true, completedAt: true, session: { select: { endsAt: true, state: true } } },
    });
    ensure(task && !task.completedAt, "That training assignment is unavailable.");
    const action = option(form, "response", ["CONFIRM", "COMPLETE"] as const);
    const now = new Date();
    if (action === "CONFIRM") {
      ensure(!task.confirmedAt && task.session.state === "PUBLISHED", "Participation is already recorded or closed.");
      await tx.trainingAssignment.update({ where: { id: task.id, tenantId, confirmedAt: null }, data: { confirmedAt: now } });
    } else {
      ensure(task.session.endsAt <= now, "Training feedback opens after the session ends.");
      const rating = integer(form, "rating", 1, 5);
      await tx.trainingAssignment.update({ where: { id: task.id, tenantId, completedAt: null }, data: {
        completedAt: now, confirmedAt: task.confirmedAt ?? now, rating, feedback: field(form, "feedback", 1200, false),
      } });
    }
    await audit(tx, ws, "TrainingAssignment", task.id, action, action === "CONFIRM" ? "Confirmed participation in a training session." : "Completed training and added feedback.");
    return action === "CONFIRM" ? "Participation confirmed." : "Training marked complete.";
  });
}
