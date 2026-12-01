"use server";

import type { TalentReviewKind } from "@prisma/client";
import { audit, day, ensure, field, idField, integer, lines, manage, option, readLines, talentAction, type TalentResource, validId } from "./server";

function resource(kind: TalentReviewKind): TalentResource {
  return kind === "PULSE" ? "pulse" : "performance";
}

function href(slug: string, kind: TalentReviewKind) {
  return `/w/${slug}/${resource(kind)}`;
}

export async function saveReviewTemplate(slug: string, kind: TalentReviewKind, form: FormData) {
  await talentAction(slug, resource(kind), href(slug, kind), async (tx, ws) => {
    manage(ws, resource(kind));
    ensure(kind === "PULSE" || kind === "PERFORMANCE", "Unknown review type.");
    const tenantId = ws.tenant.id;
    const name = field(form, "template name");
    const questions = lines(form, "questions");
    const latest = await tx.talentReviewTemplate.findFirst({ where: { tenantId, kind, name }, orderBy: { version: "desc" }, select: { version: true } });
    const template = await tx.talentReviewTemplate.create({ data: { tenantId, kind, name, version: (latest?.version ?? 0) + 1, questions } });
    await audit(tx, ws, "TalentReviewTemplate", template.id, "CREATE_VERSION", `Saved the ${kind.toLowerCase()} template ${name} version ${template.version}.`);
    return "Review template saved.";
  });
}

export async function createReviewCycle(slug: string, kind: TalentReviewKind, form: FormData) {
  await talentAction(slug, resource(kind), href(slug, kind), async (tx, ws) => {
    manage(ws, resource(kind));
    const tenantId = ws.tenant.id;
    const templateId = idField(form, "template")!;
    const template = await tx.talentReviewTemplate.findFirst({ where: { tenantId, id: templateId, kind }, select: { id: true, questions: true } });
    ensure(template, "Select a template from this workspace for this review type.");
    const participants = [...new Set(form.getAll("participants"))];
    const employeeIds = participants.filter((value): value is string => typeof value === "string" && validId(value));
    ensure(employeeIds.length === participants.length && employeeIds.length >= 1 && employeeIds.length <= 100, "Select between 1 and 100 valid employees.");
    const employees = await tx.employee.findMany({ where: { tenantId, status: "ACTIVE", id: { in: employeeIds } }, select: { id: true, managerId: true } });
    ensure(employees.length === employeeIds.length, "Every participant must be an active employee of this workspace.");
    const possibleManagers = [...new Set(employees.map((person) => person.managerId).filter((id): id is string => Boolean(id)))];
    const managers = await tx.membership.findMany({
      where: { tenantId, employeeId: { in: possibleManagers }, role: { grants: { some: { resource: resource(kind), action: "read" } } } },
      select: { employeeId: true },
    });
    const eligibleManagers = new Set(managers.map((member) => member.employeeId));
    const dueDate = day(form, "due date");
    ensure(dueDate.toISOString().slice(0, 10) >= new Date().toISOString().slice(0, 10), "Choose today or a future due date.");
    const cycle = await tx.talentReviewCycle.create({ data: {
      tenantId, kind, templateId, name: field(form, "cycle name"), dueDate,
      reviews: { create: employees.map((person) => ({
        employeeId: person.id, managerId: eligibleManagers.has(person.managerId) ? person.managerId : null,
        questions: readLines(template.questions),
      })) },
    } });
    await audit(tx, ws, "TalentReviewCycle", cycle.id, "CREATE", `Created a review cycle with ${employees.length} participant(s).`);
    return "Review cycle saved as a draft.";
  });
}

export async function changeReviewCycle(slug: string, kind: TalentReviewKind, cycleId: string, form: FormData) {
  await talentAction(slug, resource(kind), href(slug, kind), async (tx, ws) => {
    manage(ws, resource(kind));
    ensure(validId(cycleId), "Invalid review cycle.");
    const tenantId = ws.tenant.id;
    const action = option(form, "cycle action", ["OPEN", "CLOSE"] as const);
    const expected = action === "OPEN" ? "DRAFT" : "OPEN";
    const state = action === "OPEN" ? "OPEN" : "CLOSED";
    if (state === "CLOSED") {
      const remaining = await tx.talentReview.count({ where: { tenantId, cycleId, completedAt: null } });
      ensure(remaining === 0, "Complete all reviews before closing the cycle.");
    }
    const changed = await tx.talentReviewCycle.updateMany({ where: { tenantId, kind, id: cycleId, state: expected }, data: { state } });
    ensure(changed.count === 1, "The cycle is no longer in the expected state.");
    await audit(tx, ws, "TalentReviewCycle", cycleId, action, `Moved a review cycle to ${state.toLowerCase()}.`);
    return state === "OPEN" ? "Cycle opened for review." : "Cycle closed.";
  });
}

export async function saveReviewResponse(slug: string, kind: TalentReviewKind, reviewId: string, form: FormData) {
  await talentAction(slug, resource(kind), href(slug, kind), async (tx, ws) => {
    const tenantId = ws.tenant.id;
    const employeeId = ws.membership.employeeId;
    ensure(employeeId && validId(reviewId), "Review unavailable.");
    const review = await tx.talentReview.findFirst({
      where: { tenantId, id: reviewId, cycle: { kind, state: "OPEN" }, OR: [{ employeeId }, { managerId: employeeId }] },
      select: { employeeId: true, managerId: true, questions: true, completedAt: true },
    });
    ensure(review && !review.completedAt, "The review is unavailable or complete.");
    const evaluator = review.employeeId === employeeId ? "EMPLOYEE" : "MANAGER";
    const unique = { tenantId, reviewId, evaluator } as const;
    const response = await tx.talentReviewResponse.findUnique({
      where: { tenantId_reviewId_evaluator: unique }, select: { submittedAt: true, updatedAt: true },
    });
    ensure(!response?.submittedAt, "A submitted evaluation is locked.");
    ensure((response?.updatedAt.toISOString() ?? "") === field(form, "previous revision", 40, false), "Your evaluation has changed. Reload and try again.");
    const submit = option(form, "response action", ["DRAFT", "SUBMIT"] as const) === "SUBMIT";
    const answers = readLines(review.questions).map((_, index) => {
      const score = field(form, `score ${index + 1}`, 1, submit);
      const comment = field(form, `comment ${index + 1}`, 1500, false);
      return { score: score ? integer(form, `score ${index + 1}`, 1, 5) : null, comment };
    });
    const submittedAt = submit ? new Date() : null;
    await tx.talentReviewResponse.upsert({
      where: { tenantId_reviewId_evaluator: unique },
      create: { ...unique, employeeId, answers, submittedAt },
      update: { answers, submittedAt },
    });
    if (submittedAt) {
      const count = await tx.talentReviewResponse.count({ where: { tenantId, reviewId, submittedAt: { not: null } } });
      if (count === (review.managerId ? 2 : 1)) {
        await tx.talentReview.update({ where: { tenantId, id: reviewId, completedAt: null }, data: { completedAt: submittedAt } });
      }
    }
    await audit(tx, ws, "TalentReview", reviewId, submit ? "SUBMIT_EVALUATION" : "SAVE_EVALUATION", submit ? "Submitted an evaluation." : "Saved a review draft.");
    return submit ? "Evaluation submitted." : "Evaluation draft saved.";
  });
}
