"use server";

import { Prisma, type TalentReviewKind } from "@prisma/client";
import { captureFormalReviewGoals } from "./formal-review-goals";
import { activeFormalReview, formalReviewReturn, type FormalReviewView } from "./formal-review-queue";
import { canReviewDirectReport, canReviewSelf, reviewerGrants, reviewManagerScope, reviewResource } from "./review-access";
import { audit, day, ensure, field, idField, integer, lines, manage, option, readLines, talentAction, validId } from "./server";

function href(slug: string, kind: TalentReviewKind) {
  return `/w/${slug}/${reviewResource(kind)}`;
}

function returnView(kind: TalentReviewKind, form: FormData, view: FormalReviewView = "setup") {
  return kind === "PULSE" ? new URLSearchParams({ view: "quick-reviews" }) : formalReviewReturn(form, view);
}

export async function saveReviewTemplate(slug: string, kind: TalentReviewKind, form: FormData) {
  const resource = reviewResource(kind);
  await talentAction(slug, resource, href(slug, kind), async (tx, ws) => {
    manage(ws, resource);
    ensure(kind === "PULSE" || kind === "PERFORMANCE", "Unknown review type.");
    const tenantId = ws.tenant.id;
    const name = field(form, "template name");
    const questions = lines(form, "questions");
    const latest = await tx.talentReviewTemplate.findFirst({ where: { tenantId, kind, name }, orderBy: { version: "desc" }, select: { version: true } });
    const template = await tx.talentReviewTemplate.create({ data: { tenantId, kind, name, version: (latest?.version ?? 0) + 1, questions } });
    await audit(tx, ws, "TalentReviewTemplate", template.id, "CREATE_VERSION", `Saved the ${kind.toLowerCase()} template ${name} version ${template.version}.`);
    return "Review template saved.";
  }, [], returnView(kind, form));
}

export async function createReviewCycle(slug: string, kind: TalentReviewKind, form: FormData) {
  const resource = reviewResource(kind);
  await talentAction(slug, resource, href(slug, kind), async (tx, ws) => {
    manage(ws, resource);
    const tenantId = ws.tenant.id;
    const templateId = idField(form, "template")!;
    const template = await tx.talentReviewTemplate.findFirst({ where: { tenantId, id: templateId, kind }, select: { id: true, questions: true } });
    ensure(template, "Select a template from this workspace for this review type.");
    const participants = [...new Set(form.getAll("participants"))];
    const employeeIds = participants.filter((value): value is string => typeof value === "string" && validId(value));
    ensure(employeeIds.length === participants.length && employeeIds.length >= 1 && employeeIds.length <= 100, "Select between 1 and 100 valid employees.");
    const employees = await tx.employee.findMany({ where: { tenantId, status: "ACTIVE", id: { in: employeeIds } }, select: { id: true, managerId: true } });
    ensure(employees.length === employeeIds.length, "Every participant must be an active employee of this workspace.");
    const allowSelfOnly = form.get("allow self only") === "on";
    const grantsByEmployee = await reviewerGrants(tx, tenantId, resource, [
      ...new Set([...employeeIds, ...employees.flatMap(({ managerId }) => managerId ? [managerId] : [])]),
    ]);
    ensure(employees.every((person) => canReviewSelf(grantsByEmployee.get(person.id) ?? [], resource)),
      "Some participants cannot access their own evaluations. Give them an active login and review access before creating this cycle.");
    ensure(employees.every((person) => !person.managerId || (
      person.managerId !== person.id && canReviewDirectReport(grantsByEmployee.get(person.managerId) ?? [], resource)
    )), "Some reporting managers cannot evaluate their direct reports. Check their login and review permissions or update the reporting line.");
    ensure(allowSelfOnly || employees.every((person) => person.managerId),
      "Some participants have no reporting manager. Assign a manager or allow self-evaluations for employees without a manager.");
    const dueDate = day(form, "due date");
    ensure(dueDate.toISOString().slice(0, 10) >= new Date().toISOString().slice(0, 10), "Choose today or a future due date.");
    const periodStart = kind === "PERFORMANCE" ? day(form, "period start") : null;
    const periodEnd = kind === "PERFORMANCE" ? day(form, "period end") : null;
    if (periodStart && periodEnd) ensure(periodStart <= periodEnd && periodEnd <= dueDate, "Choose a review period that ends by the submission deadline.");
    const cycle = await tx.talentReviewCycle.create({ data: {
      tenantId, kind, templateId, name: field(form, "cycle name"), dueDate, periodStart, periodEnd,
      reviews: { create: employees.map((person) => ({
        employeeId: person.id, managerId: person.managerId,
        questions: readLines(template.questions),
      })) },
    } });
    await audit(tx, ws, "TalentReviewCycle", cycle.id, "CREATE", `Created a review cycle with ${employees.length} participant(s).`);
    return "Review cycle saved as a draft.";
  }, [], returnView(kind, form));
}

export async function changeReviewCycle(slug: string, kind: TalentReviewKind, cycleId: string, form: FormData) {
  const resource = reviewResource(kind);
  await talentAction(slug, resource, href(slug, kind), async (tx, ws) => {
    manage(ws, resource);
    ensure(validId(cycleId), "Invalid review cycle.");
    const tenantId = ws.tenant.id;
    const action = option(form, "cycle action", ["OPEN", "CLOSE"] as const);
    const expected = action === "OPEN" ? "DRAFT" : "OPEN";
    const state = action === "OPEN" ? "OPEN" : "CLOSED";
    if (kind === "PERFORMANCE" && state === "OPEN") {
      const [cycle, reviews] = await Promise.all([
        tx.talentReviewCycle.findFirst({ where: { tenantId, kind, id: cycleId, state: "DRAFT" }, select: { dueDate: true, periodStart: true, periodEnd: true } }),
        tx.talentReview.findMany({
          where: { tenantId, cycleId, cycle: { kind, state: "DRAFT" }, ...activeFormalReview },
          select: { id: true, employeeId: true, managerId: true },
        }),
      ]);
      ensure(cycle, "The cycle is no longer in the expected state.");
      const active = await tx.employee.findMany({
        where: { tenantId, id: { in: reviews.map(({ employeeId }) => employeeId) }, status: "ACTIVE" },
        select: { id: true, managerId: true },
      });
      const currentManagers = new Map(active.map(({ id, managerId }) => [id, managerId]));
      const grants = await reviewerGrants(tx, tenantId, resource, [
        ...new Set(reviews.flatMap(({ employeeId, managerId }) => managerId ? [employeeId, managerId] : [employeeId])),
      ]);
      ensure(reviews.every(({ employeeId, managerId }) => currentManagers.has(employeeId)
        && canReviewSelf(grants.get(employeeId) ?? [], resource)
        && (!managerId || (managerId !== employeeId && currentManagers.get(employeeId) === managerId
          && canReviewDirectReport(grants.get(managerId) ?? [], resource)))),
      "Review access or a reporting line changed. Resolve the affected participant in Manage reviews before opening the cycle.");
      await captureFormalReviewGoals(tx, tenantId, cycle, reviews);
    }
    if (state === "CLOSED") {
      const remaining = await tx.talentReview.count({ where: kind === "PERFORMANCE"
        ? { tenantId, cycleId, AND: [activeFormalReview, { OR: [{ formalState: null }, { formalState: { is: { publishedAt: null } } }] }] }
        : { tenantId, cycleId, completedAt: null } });
      ensure(remaining === 0, kind === "PERFORMANCE" ? "Publish completed reviews or resolve incomplete reviews before closing the cycle." : "Complete all reviews before closing the cycle.");
    }
    const changed = await tx.talentReviewCycle.updateMany({ where: { tenantId, kind, id: cycleId, state: expected }, data: { state } });
    ensure(changed.count === 1, "The cycle is no longer in the expected state.");
    await audit(tx, ws, "TalentReviewCycle", cycleId, action, `Moved a review cycle to ${state.toLowerCase()}.`);
    return state === "OPEN" ? "Cycle opened for review." : "Cycle closed.";
  }, [`/w/${slug}/inbox`], returnView(kind, form));
}

export async function saveReviewResponse(slug: string, kind: TalentReviewKind, reviewId: string, form: FormData) {
  const resource = reviewResource(kind);
  await talentAction(slug, resource, href(slug, kind), async (tx, ws) => {
    const tenantId = ws.tenant.id;
    const employeeId = ws.membership.employeeId;
    ensure(employeeId && validId(reviewId), "Review unavailable.");
    const review = await tx.talentReview.findFirst({
      where: { tenantId, id: reviewId, cycle: { kind, state: "OPEN" }, OR: [{ employeeId }, { managerId: employeeId }],
        ...(kind === "PERFORMANCE" ? { AND: [activeFormalReview] } : {}) },
      select: { employeeId: true, managerId: true, questions: true, completedAt: true },
    });
    ensure(review && !review.completedAt, "The review is unavailable or complete.");
    const evaluator = review.employeeId === employeeId ? "EMPLOYEE" : "MANAGER";
    if (evaluator === "EMPLOYEE") {
      ensure(canReviewSelf(ws.membership.role.grants, resource), "You do not have access to this evaluation.");
    } else {
      const subject = await tx.employee.findFirst({
        where: { id: review.employeeId, ...reviewManagerScope(ws, resource) },
        select: { id: true },
      });
      ensure(subject, "You no longer have approval access for this employee. Ask HR to check the review assignment.");
    }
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
  }, [`/w/${slug}/inbox`], returnView(kind, form, "my"));
}

export async function decideFormalReview(slug: string, reviewId: string, form: FormData) {
  await talentAction(slug, "performance", href(slug, "PERFORMANCE"), async (tx, ws) => {
    manage(ws, "performance");
    ensure(validId(reviewId), "Review unavailable.");
    const tenantId = ws.tenant.id;
    const key = { tenantId, reviewId };
    const review = await tx.talentReview.findFirst({
      where: { tenantId, id: reviewId, cycle: { kind: "PERFORMANCE", state: { not: "CLOSED" } }, ...activeFormalReview },
      select: { employeeId: true, managerId: true, completedAt: true, cycle: { select: { state: true } },
        formalState: { select: { publishedAt: true } } },
    });
    ensure(review && !review.formalState?.publishedAt, "The review is unavailable or has already been published.");
    const action = option(form, "review action", ["PUBLISH", "CANCEL", "REASSIGN"] as const);
    if (action === "PUBLISH") {
      ensure(review.cycle.state === "OPEN" && review.completedAt, "Wait for the required evaluations before publishing.");
      const published = { publishedAt: new Date(), publishedBy: ws.user.id };
      await tx.formalReviewState.upsert({ where: { tenantId_reviewId: key }, create: { ...key, ...published }, update: published });
      await audit(tx, ws, "TalentReview", reviewId, "PUBLISH", "Published a formal performance review.");
      return "Review published.";
    }
    ensure(!review.completedAt, "The evaluations are complete. Publish the review instead.");
    const reason = field(form, "reason", 500);
    if (action === "CANCEL") {
      const cancellation = { cancelledAt: new Date(), cancellationReason: reason };
      await tx.formalReviewState.upsert({ where: { tenantId_reviewId: key }, create: { ...key, ...cancellation }, update: cancellation });
      await audit(tx, ws, "TalentReview", reviewId, "CANCEL", "Cancelled an incomplete formal performance review.");
      return "Review cancelled.";
    }
    const employee = await tx.employee.findFirst({ where: { tenantId, id: review.employeeId }, select: { managerId: true } });
    const replacement = employee?.managerId;
    ensure(replacement && replacement !== review.employeeId, "Assign a reporting manager in the company hierarchy first.");
    ensure(replacement !== review.managerId, "The current reporting manager is already assigned. Update their review access or cancel the review.");
    const grants = await reviewerGrants(tx, tenantId, "performance", [replacement]);
    ensure(canReviewDirectReport(grants.get(replacement) ?? [], "performance"), "Give the current reporting manager an active login and approval access before reassigning.");
    const managerResponse = { ...key, evaluator: "MANAGER" as const };
    const prior = await tx.talentReviewResponse.findUnique({
      where: { tenantId_reviewId_evaluator: managerResponse }, select: { submittedAt: true, answers: true },
    });
    ensure(!prior?.submittedAt, "The manager already submitted their evaluation.");
    await tx.formalReviewState.upsert({ where: { tenantId_reviewId: key }, create: key, update: {} });
    await tx.formalReviewReassignment.create({ data: {
      ...key, actorId: ws.user.id, previousManagerId: review.managerId, newManagerId: replacement, reason,
      ...(prior ? { supersededDraft: prior.answers ?? Prisma.JsonNull } : {}),
    } });
    if (prior) await tx.talentReviewResponse.delete({ where: { tenantId_reviewId_evaluator: managerResponse } });
    await tx.talentReview.update({ where: { tenantId, id: reviewId, managerId: review.managerId }, data: { managerId: replacement } });
    await audit(tx, ws, "TalentReview", reviewId, "REASSIGN", "Reassigned the pending manager evaluation to the current reporting manager.");
    return "Manager evaluation reassigned.";
  }, [`/w/${slug}/inbox`], returnView("PERFORMANCE", form, "manage"));
}

export async function acknowledgeFormalReview(slug: string, reviewId: string, form: FormData) {
  await talentAction(slug, "performance", href(slug, "PERFORMANCE"), async (tx, ws) => {
    const { employeeId, role } = ws.membership;
    ensure(employeeId && validId(reviewId) && canReviewSelf(role.grants, "performance"), "Review unavailable.");
    const tenantId = ws.tenant.id;
    const changed = await tx.formalReviewState.updateMany({
      where: { tenantId, reviewId, publishedAt: { not: null }, acknowledgedAt: null, cancelledAt: null,
        review: { employeeId, cycle: { kind: "PERFORMANCE" } } },
      data: { acknowledgedAt: new Date() },
    });
    ensure(changed.count === 1, "The review is unavailable or already acknowledged.");
    await audit(tx, ws, "TalentReview", reviewId, "ACKNOWLEDGE", "Acknowledged a published formal performance review.");
    return "Review acknowledged.";
  }, [`/w/${slug}/inbox`], returnView("PERFORMANCE", form, "my"));
}
