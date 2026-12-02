"use server";

import { Prisma } from "@prisma/client";
import { hasTenantGrant, type WorkspaceContext } from "@/lib/access";
import { goalReturnQuery } from "./goal-filters";
import { isEditableGoal } from "./goal-lifecycle";
import { audit, ensure, field, idField, integer, personFor, talentAction, validId, type TalentTransaction } from "./server";

function measure(form: FormData, name: "baseline" | "target" | "current") {
  const value = field(form, name, 20);
  ensure(/^[+-]?(?:\d{1,14}(?:\.\d{0,4})?|\.\d{1,4})$/.test(value), `Enter a valid ${name} with up to four decimal places.`);
  return new Prisma.Decimal(value);
}

async function ownedObjective(tx: TalentTransaction, workspace: WorkspaceContext, goalId: string) {
  ensure(validId(goalId), "Invalid objective.");
  const tenantId = workspace.tenant.id;
  const canManage = hasTenantGrant(workspace, "goals", "manage");
  const employeeId = workspace.membership.employeeId;
  ensure(canManage || employeeId, "This objective is unavailable.");
  const goal = await tx.goal.findFirst({
    where: { id: goalId, tenantId, isObjective: true, ...(!canManage && employeeId ? { employeeId } : {}) },
    select: { id: true, tenantId: true, employeeId: true, state: true, version: true, progress: true },
  });
  ensure(goal, "This objective is unavailable.");
  await personFor(tx, workspace, "goals", goal.employeeId);
  return goal;
}

async function touchObjective(tx: TalentTransaction, goal: Awaited<ReturnType<typeof ownedObjective>>, progress?: number) {
  const updated = await tx.goal.updateMany({
    where: { id: goal.id, tenantId: goal.tenantId, state: goal.state, version: goal.version },
    data: { progress, version: { increment: 1 } },
  });
  ensure(updated.count === 1, "This objective changed. Reload and try again.");
}

function recordDefinitionChange(tx: TalentTransaction, workspace: WorkspaceContext, goal: Awaited<ReturnType<typeof ownedObjective>>,
  action: "EDIT_KEY_RESULT" | "ADD_KEY_RESULT" | "REMOVE_KEY_RESULT", title: string) {
  return tx.goalUpdate.create({
    data: {
      tenantId: goal.tenantId, goalId: goal.id, actorId: workspace.user.id, action, progress: goal.progress, note: title,
    },
  });
}

export async function saveKeyResult(slug: string, goalId: string, form: FormData) {
  await talentAction(slug, "goals", `/w/${slug}/goals`, async (tx, workspace) => {
    const goal = await ownedObjective(tx, workspace, goalId);
    ensure(isEditableGoal(goal.state), "Key result definitions can be changed in draft or after a return.");
    const title = field(form, "title", 120);
    const unit = field(form, "unit", 40);
    const baseline = measure(form, "baseline");
    const target = measure(form, "target");
    ensure(!baseline.eq(target), "The target must differ from the starting value.");
    const weight = field(form, "weight", 3, false) ? integer(form, "weight", 1, 100) : 1;
    const id = idField(form, "id", false);
    const scope = { tenantId: goal.tenantId, goalId: goal.id };
    const data = { title, unit, baseline, target, current: baseline, weight };
    if (id) {
      const version = integer(form, "version", 1, 2147483646);
      const result = await tx.goalKeyResult.updateMany({ where: { ...scope, id, version }, data: { ...data, version: { increment: 1 } } });
      ensure(result.count === 1, "This key result changed. Reload and try again.");
      await touchObjective(tx, goal);
      await recordDefinitionChange(tx, workspace, goal, "EDIT_KEY_RESULT", title);
      await audit(tx, workspace, "Goal", goalId, "EDIT_KEY_RESULT", "Edited a key result definition.");
      return "Key result updated.";
    }
    ensure(await tx.goalKeyResult.count({ where: scope }) < 20, "An objective can have up to 20 key results.");
    await tx.goalKeyResult.create({ data: { ...scope, ...data } });
    await touchObjective(tx, goal);
    await recordDefinitionChange(tx, workspace, goal, "ADD_KEY_RESULT", title);
    await audit(tx, workspace, "Goal", goalId, "ADD_KEY_RESULT", "Added a key result to an objective.");
    return "Key result added.";
  }, [`/w/${slug}/goals/${goalId}`], goalReturnQuery(form));
}

export async function removeKeyResult(slug: string, goalId: string, form: FormData) {
  await talentAction(slug, "goals", `/w/${slug}/goals`, async (tx, workspace) => {
    const goal = await ownedObjective(tx, workspace, goalId);
    ensure(isEditableGoal(goal.state), "Key result definitions can be changed in draft or after a return.");
    const id = idField(form, "id")!;
    const version = integer(form, "version", 1, 2147483646);
    const scope = { id, goalId: goal.id, tenantId: goal.tenantId, version };
    const result = await tx.goalKeyResult.findFirst({ where: scope, select: { title: true } });
    ensure(result, "This key result changed. Reload and try again.");
    const removed = await tx.goalKeyResult.deleteMany({ where: scope });
    ensure(removed.count === 1, "This key result changed. Reload and try again.");
    await touchObjective(tx, goal);
    await recordDefinitionChange(tx, workspace, goal, "REMOVE_KEY_RESULT", result.title);
    await audit(tx, workspace, "Goal", goalId, "REMOVE_KEY_RESULT", "Removed a draft key result.");
    return "Key result removed.";
  }, [`/w/${slug}/goals/${goalId}`], goalReturnQuery(form));
}

export async function checkInKeyResult(slug: string, goalId: string, form: FormData) {
  await talentAction(slug, "goals", `/w/${slug}/goals`, async (tx, workspace) => {
    const goal = await ownedObjective(tx, workspace, goalId);
    ensure(goal.state === "APPROVED", "Check-ins are available only for active objectives.");
    const id = idField(form, "id")!;
    const version = integer(form, "version", 1, 2147483646);
    const current = measure(form, "current");
    const note = field(form, "note", 1000, false);
    const scope = { goalId: goal.id, tenantId: goal.tenantId };
    const result = await tx.goalKeyResult.findFirst({ where: { ...scope, id, version }, select: { current: true } });
    ensure(result, "This key result changed. Reload and try again.");
    ensure(!current.eq(result.current) || note, "Enter a new value or add a note.");
    const changed = await tx.goalKeyResult.updateMany({ where: { ...scope, id, version }, data: { current, version: { increment: 1 } } });
    ensure(changed.count === 1, "This key result changed. Reload and try again.");
    await tx.goalKeyResultCheckIn.create({
      data: { tenantId: goal.tenantId, keyResultId: id, actorId: workspace.user.id, previousValue: result.current, currentValue: current, note },
    });
    const results = await tx.goalKeyResult.findMany({ where: scope, select: { baseline: true, current: true, target: true, weight: true } });
    let weighted = new Prisma.Decimal(0);
    let weights = 0;
    for (const keyResult of results) {
      const range = keyResult.target.minus(keyResult.baseline);
      const fraction = range.isZero() ? new Prisma.Decimal(0) : keyResult.current.minus(keyResult.baseline).div(range);
      const progress = Prisma.Decimal.min(1, Prisma.Decimal.max(0, fraction));
      weighted = weighted.plus(progress.times(keyResult.weight));
      weights += keyResult.weight;
    }
    const progress = weights > 0 ? weighted.times(100).div(weights).floor().toNumber() : 0;
    await touchObjective(tx, goal, progress);
    await tx.goalUpdate.create({ data: { tenantId: goal.tenantId, goalId: goal.id, actorId: workspace.user.id, action: "KEY_RESULT_CHECK_IN", progress, note } });
    await audit(tx, workspace, "Goal", goalId, "KEY_RESULT_CHECK_IN", `Recorded a key result check-in at ${progress}% objective progress.`);
    return progress === 100 ? "Check-in saved. All targets are met." : "Check-in saved.";
  }, [`/w/${slug}/home`, `/w/${slug}/goals/${goalId}`], goalReturnQuery(form));
}
