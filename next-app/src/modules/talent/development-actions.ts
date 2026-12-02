"use server";

import { hasTenantGrant } from "@/lib/access";
import { audit, day, ensure, field, idField, integer, lines, manage, option, personFor, talentAction, tenantPerson, validId } from "./server";
import { goalReturnQuery } from "./goal-filters";

export async function saveGoalTemplate(slug: string, form: FormData) {
  const returnQuery = goalReturnQuery(form);
  returnQuery.set("panel", "library");
  await talentAction(slug, "goals", `/w/${slug}/goals`, async (tx, ws) => {
    manage(ws, "goals");
    const tenantId = ws.tenant.id;
    const title = field(form, "goal name");
    const description = field(form, "details", 1500);
    const weight = integer(form, "weight", 1, 100);
    const template = await tx.talentGoalTemplate.upsert({
      where: { tenantId_title: { tenantId, title } }, create: { tenantId, title, description, weight }, update: { description, weight },
    });
    await audit(tx, ws, "TalentGoalTemplate", template.id, "SAVE", `Saved a goal library entry named ${title}.`);
    return "Goal library entry saved.";
  }, [], returnQuery);
}

export async function createGoal(slug: string, form: FormData) {
  const returnQuery = goalReturnQuery(form);
  returnQuery.set("panel", "create");
  await talentAction(slug, "goals", `/w/${slug}/goals`, async (tx, ws) => {
    const tenantId = ws.tenant.id;
    const requested = idField(form, "employee", false);
    const employeeId = requested ?? ws.membership.employeeId;
    ensure(employeeId, "Choose an employee for this goal.");
    if (employeeId === ws.membership.employeeId) {
      await personFor(tx, ws, "goals", employeeId);
    } else if (hasTenantGrant(ws, "goals", "manage")) {
      await tenantPerson(tx, ws, employeeId);
    } else {
      await personFor(tx, ws, "goals", employeeId, "approve");
    }
    const parentId = idField(form, "parent goal", false);
    if (parentId) {
      const parent = await tx.goal.findFirst({ where: { tenantId, id: parentId, employeeId }, select: { id: true } });
      ensure(parent, "A subgoal must belong to the same employee as its parent.");
    }
    const templateId = idField(form, "goal template", false);
    const template = templateId ? await tx.talentGoalTemplate.findFirst({ where: { tenantId, id: templateId } }) : null;
    ensure(!templateId || template, "That goal template is unavailable.");
    const title = field(form, "goal name", 120, false) || template?.title;
    const description = field(form, "details", 1500, false) || template?.description || "";
    ensure(title, "Enter a goal name or choose a goal template.");
    const weight = field(form, "weight", 3, false) ? integer(form, "weight", 1, 100) : template?.weight ?? 100;
    const type = field(form, "goal type", 5, false) || "GOAL";
    ensure(type === "GOAL" || type === "OKR", "Choose a goal or an OKR objective.");
    const isObjective = type === "OKR";
    const goal = await tx.goal.create({ data: {
      tenantId, employeeId, parentId, title, description, dueDate: day(form, "due date"), weight, isObjective,
    } });
    await audit(tx, ws, "Goal", goal.id, "CREATE", `Created the goal ${goal.title}.`);
    return isObjective ? "Objective saved. Add a measurable key result before submitting." : "Goal saved as a draft.";
  }, [], returnQuery);
}

export async function updateGoal(slug: string, id: string, form: FormData) {
  await talentAction(slug, "goals", `/w/${slug}/goals`, async (tx, ws) => {
    const tenantId = ws.tenant.id;
    ensure(validId(id), "Invalid goal.");
    const goal = await tx.goal.findFirst({ where: { tenantId, id }, select: { employeeId: true, state: true, progress: true, isObjective: true, _count: { select: { keyResults: true } } } });
    ensure(goal, "Goal not found.");
    const state = option(form, "current status", ["DRAFT", "PENDING", "APPROVED", "REJECTED", "COMPLETE"] as const);
    ensure(goal.state === state, "The goal changed. Reload and try again.");
    const action = option(form, "goal action", ["SUBMIT", "APPROVE", "REJECT", "PROGRESS"] as const);
    const isOwner = ws.membership.employeeId === goal.employeeId;
    const isManager = hasTenantGrant(ws, "goals", "manage");
    let target: "DRAFT" | "PENDING" | "APPROVED" | "REJECTED" | "COMPLETE" = state;
    let progress = goal.progress;
    if (action === "APPROVE" || action === "REJECT") {
      ensure(state === "PENDING" && !isOwner, "Only an independent reviewer can decide a pending goal.");
      await personFor(tx, ws, "goals", goal.employeeId, "approve");
      target = action === "APPROVE" ? "APPROVED" : "REJECTED";
    } else {
      ensure(isOwner || isManager, "Only the goal owner or an administrator can make that change.");
      if (action === "SUBMIT") {
        ensure(state === "DRAFT" || state === "REJECTED", "Only draft or rejected goals can be submitted.");
        ensure(!goal.isObjective || goal._count.keyResults > 0, "Add at least one key result before submitting the objective.");
        target = "PENDING";
      } else {
        ensure(state === "APPROVED", "Only approved goals can be updated.");
        ensure(!goal.isObjective, "Update a key result to change the objective’s progress.");
        progress = integer(form, "progress", 0, 100);
        ensure(integer(form, "previous progress", 0, 100) === goal.progress, "Goal progress changed. Reload and try again.");
        if (progress === 100) target = "COMPLETE";
      }
    }
    const note = field(form, "note", 1000, action === "REJECT");
    await tx.goal.update({ where: { id, tenantId, state: goal.state, progress: goal.progress }, data: { state: target, progress } });
    await tx.goalUpdate.create({ data: { tenantId, goalId: id, actorId: ws.user.id, action, progress, note } });
    await audit(tx, ws, "Goal", id, action, `A goal moved to ${target.toLowerCase()} at ${progress}% progress.`);
    return {
      PENDING: "Goal sent to your manager for approval.",
      APPROVED: action === "APPROVE" ? "Goal approved." : "Progress saved.",
      REJECTED: "Goal sent back to the employee with your note.",
      COMPLETE: "Goal marked complete. Well done!",
      DRAFT: "Goal saved.",
    }[target];
  }, [`/w/${slug}/home`, `/w/${slug}/inbox`], goalReturnQuery(form));
}

export async function createDevelopmentPlan(slug: string, form: FormData) {
  await talentAction(slug, "career", `/w/${slug}/career`, async (tx, ws) => {
    manage(ws, "career");
    const tenantId = ws.tenant.id;
    const employeeId = idField(form, "employee")!;
    const coachId = idField(form, "coach")!;
    await tenantPerson(tx, ws, employeeId);
    await tenantPerson(tx, ws, coachId);
    ensure(employeeId !== coachId, "Choose a coach other than the employee.");
    const goalId = idField(form, "linked goal", false);
    const existing = goalId ? await tx.goal.findFirst({ where: { tenantId, employeeId, id: goalId, state: { in: ["APPROVED", "COMPLETE"] } }, select: { title: true } }) : null;
    ensure(!goalId || existing, "A linked goal must be approved and belong to the employee.");
    const objectives = lines(form, "objectives").map((title) => ({ title, goalId: null as string | null }));
    if (existing && goalId) objectives.push({ title: existing.title, goalId });
    const plan = await tx.developmentPlan.create({ data: {
      tenantId, employeeId, coachId, title: field(form, "plan name"),
      focus: option(form, "focus", ["Current role", "Future role", "General development"] as const),
      dueDate: day(form, "due date"), objectives: { create: objectives },
    } });
    await audit(tx, ws, "DevelopmentPlan", plan.id, "CREATE", `Created the plan ${plan.title}.`);
    return "Development plan saved as a draft.";
  });
}

export async function updateDevelopmentPlan(slug: string, id: string, form: FormData) {
  await talentAction(slug, "career", `/w/${slug}/career`, async (tx, ws) => {
    const tenantId = ws.tenant.id;
    ensure(validId(id), "Invalid plan.");
    const plan = await tx.developmentPlan.findFirst({ where: { tenantId, id }, select: { id: true, state: true, employeeId: true, coachId: true } });
    ensure(plan, "Development plan not found.");
    const memberId = ws.membership.employeeId;
    const coach = memberId && plan.coachId === memberId;
    const owner = memberId && plan.employeeId === memberId;
    const administrator = hasTenantGrant(ws, "career", "manage");
    const action = option(form, "plan action", ["ACTIVATE", "COMPLETE", "OBJECTIVE"] as const);
    if (action === "OBJECTIVE") {
      ensure(plan.state === "ACTIVE" && (coach || owner || administrator), "This objective is unavailable.");
      const objectiveId = idField(form, "objective")!;
      const changed = await tx.developmentObjective.updateMany({ where: { tenantId, planId: id, id: objectiveId, completedAt: null }, data: { completedAt: new Date() } });
      ensure(changed.count === 1, "The objective is already complete or unavailable.");
    } else {
      ensure(coach || administrator, "Only the assigned coach or an administrator can change the plan status.");
      const previous = action === "ACTIVATE" ? "DRAFT" : "ACTIVE";
      ensure(plan.state === previous, "The plan is not in the expected state.");
      if (action === "COMPLETE") {
        const open = await tx.developmentObjective.count({ where: { tenantId, planId: id, completedAt: null } });
        ensure(open === 0, "Complete the outstanding objectives first.");
      }
      await tx.developmentPlan.update({ where: { id, tenantId, state: previous }, data: { state: action === "ACTIVATE" ? "ACTIVE" : "COMPLETE" } });
    }
    await audit(tx, ws, "DevelopmentPlan", id, action, action === "OBJECTIVE" ? "Completed a development objective." : "Updated the development plan status.");
    return "Development plan updated.";
  });
}

export async function saveTalentAssessment(slug: string, form: FormData) {
  await talentAction(slug, "career", `/w/${slug}/career/matrix`, async (tx, ws) => {
    manage(ws, "career");
    const tenantId = ws.tenant.id;
    const employeeId = idField(form, "employee")!;
    await tenantPerson(tx, ws, employeeId);
    const performance = integer(form, "performance", 1, 3);
    const potential = integer(form, "potential", 1, 3);
    const assessment = await tx.talentAssessment.upsert({
      where: { tenantId_employeeId: { tenantId, employeeId } },
      create: { tenantId, employeeId, performance, potential },
      update: { performance, potential },
    });
    await audit(tx, ws, "TalentAssessment", assessment.id, "SAVE", "Saved a career matrix assessment.");
    return "Matrix placement saved.";
  });
}
