"use server";

import { hasTenantGrant } from "@/lib/access";
import { localDate } from "@/modules/workforce/roster-time";
import { audit, day, ensure, field, idField, integer, lines, manage, option, personFor, talentAction, tenantPerson, validId } from "./server";
import { goalReturnQuery } from "./goal-filters";
import { checkGoalParent, checkGoalPeriod, goalOutcomes, goalStates, isEditableGoal } from "./goal-lifecycle";

const goalHomePaths = (slug: string) => [`/w/${slug}/home`, `/w/${slug}/inbox`];

export async function createGoalPeriod(slug: string, form: FormData) {
  const query = goalReturnQuery(form);
  query.set("panel", "periods");
  await talentAction(slug, "goals", `/w/${slug}/goals`, async (tx, ws) => {
    manage(ws, "goals");
    const tenantId = ws.tenant.id;
    const name = field(form, "period name", 80);
    const startsOn = day(form, "period start");
    const endsOn = day(form, "period end");
    ensure(startsOn <= endsOn, "The period must end on or after its start.");
    const duplicate = await tx.talentGoalPeriod.findFirst({ where: { tenantId, name: { equals: name, mode: "insensitive" } } });
    ensure(!duplicate, "A planning period already uses that name.");
    const period = await tx.talentGoalPeriod.create({ data: { tenantId, name, startsOn, endsOn } });
    await audit(tx, ws, "GoalPeriod", period.id, "CREATE", "Created a goal planning period.");
    return "Planning period created.";
  }, [], query);
}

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
    await personFor(tx, ws, "goals", employeeId);
    if (employeeId !== ws.membership.employeeId && !hasTenantGrant(ws, "goals", "manage")) {
      await personFor(tx, ws, "goals", employeeId, "approve");
    }
    const parentId = idField(form, "parent goal", false);
    await checkGoalParent(tx, tenantId, employeeId, parentId);
    const templateId = idField(form, "goal template", false);
    const template = templateId ? await tx.talentGoalTemplate.findFirst({ where: { tenantId, id: templateId } }) : null;
    ensure(!templateId || template, "That goal template is unavailable.");
    const title = field(form, "goal name", 120, false) || template?.title;
    const description = field(form, "details", 1500, false) || template?.description;
    ensure(title && description, "Enter a goal name and details or choose a goal template.");
    const weight = field(form, "weight", 3, false) ? integer(form, "weight", 1, 100) : template?.weight ?? 100;
    const type = field(form, "goal type", 5, false) || "GOAL";
    ensure(type === "GOAL" || type === "OKR", "Choose a goal or an OKR objective.");
    const isObjective = type === "OKR";
    const dueDate = day(form, "due date");
    const periodId = idField(form, "goal period", false);
    await checkGoalPeriod(tx, tenantId, periodId, dueDate);
    const goal = await tx.goal.create({ data: {
      tenantId, employeeId, parentId, periodId, title, description, dueDate, weight, isObjective,
      alignable: form.get("share for alignment") === "on",
    } });
    await tx.goalUpdate.create({
      data: { tenantId, goalId: goal.id, actorId: ws.user.id, action: "CREATE", progress: 0, note: "" },
    });
    await audit(tx, ws, "Goal", goal.id, "CREATE", `Created the goal ${goal.title}.`);
    return isObjective ? "Objective saved. Add a measurable key result before submitting." : "Goal saved as a draft.";
  }, [], returnQuery);
}

export async function updateGoal(slug: string, id: string, form: FormData) {
  await talentAction(slug, "goals", `/w/${slug}/goals`, async (tx, ws) => {
    const tenantId = ws.tenant.id;
    ensure(validId(id), "Invalid goal.");
    const goal = await tx.goal.findFirst({
      where: { tenantId, id },
      include: { _count: { select: { keyResults: true } }, period: { select: { startsOn: true } } },
    });
    ensure(goal, "Goal not found.");
    await personFor(tx, ws, "goals", goal.employeeId);
    const state = option(form, "current status", goalStates);
    const version = integer(form, "goal version", 1, 2147483646);
    ensure(goal.state === state && goal.version === version, "The goal changed. Reload and try again.");
    const action = option(form, "goal action", ["EDIT", "SUBMIT", "WITHDRAW", "APPROVE", "RETURN", "PROGRESS", "CLOSE", "REOPEN"] as const);
    const isOwner = ws.membership.employeeId === goal.employeeId;
    const ownerOrAdmin = isOwner || hasTenantGrant(ws, "goals", "manage");
    const reasonRequired = action === "RETURN" || action === "WITHDRAW" || action === "CLOSE" || action === "REOPEN";
    const note = field(form, "note", 1000, reasonRequired);
    if (action === "APPROVE" || action === "RETURN") {
      ensure(state === "PENDING" && !isOwner, "Only an independent reviewer can decide a pending goal.");
      await personFor(tx, ws, "goals", goal.employeeId, "approve");
    } else {
      ensure(ownerOrAdmin, "Only the goal owner or an administrator can make that change.");
    }

    const changes: {
      state?: typeof goal.state;
      title?: string;
      description?: string;
      weight?: number;
      dueDate?: Date;
      periodId?: string | null;
      parentId?: string | null;
      alignable?: boolean;
      progress?: number;
      outcome?: typeof goal.outcome;
      closedOn?: Date | null;
    } = {};
    switch (action) {
      case "EDIT": {
        ensure(isEditableGoal(state), "Only an editable draft or returned goal can be changed.");
        const dueDate = day(form, "due date");
        const periodId = idField(form, "goal period", false);
        const parentId = idField(form, "parent goal", false);
        await checkGoalPeriod(tx, tenantId, periodId, dueDate);
        if (goal.parentId !== parentId) await checkGoalParent(tx, tenantId, goal.employeeId, parentId, id);
        Object.assign(changes, {
          title: field(form, "goal name", 120),
          description: field(form, "details", 1500),
          weight: integer(form, "weight", 1, 100),
          alignable: form.get("share for alignment") === "on",
          dueDate, periodId, parentId,
        });
        break;
      }
      case "SUBMIT":
        ensure(isEditableGoal(state), "Only draft or returned goals can be submitted.");
        ensure(!goal.isObjective || goal._count.keyResults > 0, "Add at least one key result before submitting the objective.");
        changes.state = "PENDING";
        break;
      case "WITHDRAW":
        ensure(state === "PENDING", "Only a goal waiting for review can be withdrawn.");
        changes.state = "DRAFT";
        break;
      case "APPROVE":
        changes.state = "APPROVED";
        break;
      case "RETURN":
        changes.state = "REJECTED";
        break;
      case "PROGRESS":
        ensure(state === "APPROVED" && !goal.isObjective, "Record progress on an active individual goal.");
        changes.progress = integer(form, "progress", 0, 100);
        ensure(changes.progress !== goal.progress || note, "Enter new progress or add a note.");
        break;
      case "CLOSE": {
        ensure(state === "APPROVED", "Only an active goal can be closed.");
        const date = day(form, "outcome date");
        const settings = await tx.organizationSettings.findUnique({ where: { tenantId }, select: { timeZone: true } });
        ensure(date.toISOString().slice(0, 10) <= localDate(new Date(), settings?.timeZone ?? "UTC")
          && (!goal.period || date >= goal.period.startsOn),
          "Choose a date from the start of the planning period through today.");
        changes.state = "COMPLETE";
        changes.outcome = option(form, "outcome", goalOutcomes);
        changes.closedOn = date;
        break;
      }
      case "REOPEN":
        ensure(state === "COMPLETE", "Only a closed goal can be reopened.");
        changes.state = "APPROVED";
        changes.outcome = null;
        changes.closedOn = null;
        break;
    }
    const changed = await tx.goal.updateMany({
      where: { id, tenantId, version, state },
      data: { ...changes, version: { increment: 1 } },
    });
    ensure(changed.count === 1, "The goal changed. Reload and try again.");
    const progress = changes.progress ?? goal.progress;
    await tx.goalUpdate.create({ data: {
      tenantId, goalId: id, actorId: ws.user.id, action, progress, note,
      outcome: changes.outcome, effectiveDate: changes.closedOn,
    } });
    await audit(tx, ws, "Goal", id, action, `Goal workflow action recorded at ${progress}% attainment.`);
    return {
      EDIT: "Draft saved.", SUBMIT: "Goal submitted for review.", WITHDRAW: "Goal withdrawn to draft.",
      APPROVE: "Goal approved.", RETURN: "Goal returned for changes.", PROGRESS: "Progress saved.",
      CLOSE: "Goal closed with its recorded outcome.", REOPEN: "Goal reopened.",
    }[action];
  }, [...goalHomePaths(slug), `/w/${slug}/goals/${id}`], goalReturnQuery(form));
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
