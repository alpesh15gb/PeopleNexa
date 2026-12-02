"use server";

import { workspaceTimeZone } from "@/lib/time-zone";

import { revalidatePath } from "next/cache";
import { redirect, notFound } from "next/navigation";
import type { ApplicationStage } from "@prisma/client";

import { db } from "@/lib/db";
import { audit, day, ensure, field, idField, inputError, instant, manage, option, readLines, serializable, talentAction, tenantPerson, validId } from "./server";
import { vacancyDraftRevision, vacancyInput } from "./vacancy";

const stages = ["APPLIED", "SCREENING", "INTERVIEW", "OFFER", "PREBOARDING", "HIRED", "REJECTED"] as const;
const transitions: Record<ApplicationStage, ApplicationStage[]> = {
  APPLIED: ["SCREENING", "REJECTED"],
  SCREENING: ["INTERVIEW", "REJECTED"],
  INTERVIEW: ["OFFER", "REJECTED"],
  OFFER: ["PREBOARDING", "REJECTED"],
  PREBOARDING: ["REJECTED"],
  HIRED: [],
  REJECTED: [],
};

const board = (slug: string) => `/w/${slug}/recruiting`;
const careers = (slug: string) => `/jobs/${slug}`;
const detail = (slug: string, id: string) => `${board(slug)}/applications/${id}`;

export async function createVacancy(slug: string, form: FormData) {
  await talentAction(slug, "recruiting", board(slug), async (tx, ws) => {
    manage(ws, "recruiting");
    const draft = vacancyInput(form);
    if (draft.managerId) await tenantPerson(tx, ws, draft.managerId);
    const tenantId = ws.tenant.id;
    const templateId = idField(form, "source template", false);
    if (templateId) {
      const template = await tx.talentVacancyTemplate.findFirst({ where: { id: templateId, tenantId }, select: { id: true } });
      ensure(template, "Select a vacancy template from this workspace.");
    }
    const vacancy = await tx.vacancy.create({ data: {
      tenantId, templateId, ...draft,
    } });
    await audit(tx, ws, "Vacancy", vacancy.id, "CREATE", `Created the vacancy ${draft.title}.`);
    return "Vacancy saved as a draft.";
  });
}

export async function saveVacancyTemplate(slug: string, form: FormData) {
  await talentAction(slug, "recruiting", `${board(slug)}/templates`, async (tx, ws) => {
    manage(ws, "recruiting");
    const tenantId = ws.tenant.id;
    const name = field(form, "template name");
    const draft = vacancyInput(form);
    if (draft.managerId) await tenantPerson(tx, ws, draft.managerId);
    const latest = await tx.talentVacancyTemplate.findFirst({
      where: { tenantId, name }, orderBy: { version: "desc" }, select: { version: true },
    });
    const template = await tx.talentVacancyTemplate.create({
      data: { tenantId, name, version: (latest?.version ?? 0) + 1, ...draft },
    });
    await audit(tx, ws, "TalentVacancyTemplate", template.id, "CREATE_VERSION", `Saved vacancy template ${name} version ${template.version}.`);
    return "Vacancy template saved.";
  }, [board(slug)]);
}

export async function saveVacancyDraft(slug: string, id: string, revision: string, form: FormData) {
  await talentAction(slug, "recruiting", `${board(slug)}/vacancies/${id}`, async (tx, ws) => {
    manage(ws, "recruiting");
    ensure(validId(id), "Invalid vacancy.");
    const tenantId = ws.tenant.id;
    const previous = await tx.vacancy.findFirst({ where: { tenantId, id, state: "DRAFT" } });
    ensure(previous, "Only draft vacancies can be edited.");
    ensure(vacancyDraftRevision(previous) === revision, "This draft changed. Reload and try again.");
    const draft = vacancyInput(form);
    if (draft.managerId) await tenantPerson(tx, ws, draft.managerId);
    await tx.vacancy.update({ where: { tenantId, id, state: "DRAFT" }, data: draft });
    await audit(tx, ws, "Vacancy", id, "UPDATE", `Updated the draft vacancy ${draft.title}.`);
    return "Vacancy draft saved.";
  }, [board(slug)]);
}

export async function setVacancyState(slug: string, id: string, target: "PUBLISHED" | "CLOSED", _form: FormData) {
  await talentAction(slug, "recruiting", board(slug), async (tx, ws) => {
    manage(ws, "recruiting");
    ensure(validId(id) && (target === "PUBLISHED" || target === "CLOSED"), "Invalid vacancy action.");
    const previous = target === "PUBLISHED" ? "DRAFT" : "PUBLISHED";
    const updated = await tx.vacancy.updateMany({
      where: { tenantId: ws.tenant.id, id, state: previous },
      data: { state: target, ...(target === "PUBLISHED" ? { publishedAt: new Date() } : {}) },
    });
    ensure(updated.count === 1, "That vacancy is no longer in the expected state.");
    await audit(tx, ws, "Vacancy", id, target === "PUBLISHED" ? "PUBLISH" : "CLOSE", `${target === "PUBLISHED" ? "Published" : "Closed"} a vacancy.`);
    return target === "PUBLISHED" ? "Vacancy published on your careers page." : "Vacancy closed.";
  }, [careers(slug), `${careers(slug)}/${id}`]);
}

export async function applyForVacancy(slug: string, vacancyId: string, form: FormData) {
  if (!validId(vacancyId) || !/^[a-z0-9-]{1,80}$/.test(slug)) notFound();
  const workspace = await db.tenant.findUnique({ where: { slug }, select: { id: true } });
  if (!workspace) notFound();
  const path = `${careers(slug)}/${vacancyId}`;
  try {
    await serializable(async (tx) => {
      ensure(!field(form, "website", 150, false), "The application could not be submitted.");
      const firstName = field(form, "first name", 80);
      const lastName = field(form, "last name", 80);
      const email = field(form, "email", 254).toLowerCase();
      ensure(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email), "Enter a valid email.");
      ensure(form.get("consent") === "on", "Confirm the application privacy notice.");
      const vacancy = await tx.vacancy.findFirst({ where: { tenantId: workspace.id, id: vacancyId, state: "PUBLISHED" }, select: { id: true, positions: true, applicationQuestions: true } });
      ensure(vacancy, "Applications for this vacancy are closed.");
      const filled = await tx.application.count({ where: { tenantId: workspace.id, vacancyId, stage: "HIRED" } });
      ensure(filled < vacancy.positions, "Applications for this vacancy are closed.");
      const candidate = await tx.candidate.upsert({
        where: { tenantId_email: { tenantId: workspace.id, email } },
        create: { tenantId: workspace.id, firstName, lastName, email },
        update: {},
        select: { id: true },
      });
      const records = await tx.application.createManyAndReturn({
        data: [{
          tenantId: workspace.id, vacancyId, candidateId: candidate.id,
          note: field(form, "application note", 3500, false),
          answers: readLines(vacancy.applicationQuestions).map((question, index) => ({ question, answer: field(form, `answer ${index + 1}`, 1200) })),
        }],
        skipDuplicates: true,
        select: { id: true },
      });
      if (records[0]) await tx.applicationStageEvent.create({
        data: { tenantId: workspace.id, applicationId: records[0].id, stage: "APPLIED", note: "Submitted from the careers page." },
      });
    });
  } catch (error) {
    redirect(`${path}?error=${encodeURIComponent(inputError(error))}`);
  }
  revalidatePath(board(slug));
  redirect(`${path}?notice=Application%20received.`);
}

export async function moveApplication(slug: string, id: string, form: FormData) {
  await talentAction(slug, "recruiting", detail(slug, id), async (tx, ws) => {
    manage(ws, "recruiting");
    ensure(validId(id), "Invalid application.");
    const tenantId = ws.tenant.id;
    const app = await tx.application.findFirst({ where: { tenantId, id }, select: { id: true, stage: true, offer: { select: { id: true } } } });
    ensure(app, "Application not found.");
    const from = option(form, "current stage", stages);
    const to = option(form, "stage", stages);
    ensure(app.stage === from && transitions[app.stage].includes(to), "The allowed stage changed. Reload and try again.");
    if (to === "PREBOARDING") ensure(app.offer, "Record the offer before starting preboarding.");
    await tx.application.update({ where: { id, tenantId, stage: from }, data: { stage: to } });
    await tx.applicationStageEvent.create({ data: { tenantId, applicationId: id, actorId: ws.user.id, stage: to, note: field(form, "note", 1000, false) } });
    if (to === "PREBOARDING") {
      await tx.onboardingCase.create({ data: {
        tenantId, applicationId: id, title: "Candidate preboarding", kind: "PREBOARDING",
        tasks: { create: [{ title: "Confirm start date and eligibility", position: 0 }, { title: "Review pre-employment information", position: 1 }] },
      } });
    }
    await audit(tx, ws, "Application", id, "STAGE", `Moved an application from ${from.toLowerCase()} to ${to.toLowerCase()}.`);
    return "Application stage updated.";
  }, [board(slug), `/w/${slug}/onboarding`]);
}

export async function scheduleInterview(slug: string, id: string, form: FormData) {
  await talentAction(slug, "recruiting", detail(slug, id), async (tx, ws) => {
    manage(ws, "recruiting");
    ensure(validId(id), "Invalid application.");
    const tenantId = ws.tenant.id;
    const interviewerId = idField(form, "interviewer")!;
    await tenantPerson(tx, ws, interviewerId);
    const app = await tx.application.findFirst({ where: { tenantId, id, stage: "INTERVIEW" }, select: { id: true } });
    ensure(app, "Only applications at the interview stage can receive interview appointments.");
    const scheduledAt = instant(form, "interview time", await workspaceTimeZone(tenantId));
    ensure(scheduledAt > new Date(), "Choose a future interview time.");
    await tx.talentInterview.create({ data: { tenantId, applicationId: id, interviewerId, title: field(form, "title"), scheduledAt } });
    await audit(tx, ws, "Application", id, "INTERVIEW_SCHEDULE", "Scheduled a candidate interview.");
    return "Interview recorded.";
  });
}

export async function saveOffer(slug: string, id: string, form: FormData) {
  await talentAction(slug, "recruiting", detail(slug, id), async (tx, ws) => {
    manage(ws, "recruiting");
    ensure(validId(id), "Invalid application.");
    const tenantId = ws.tenant.id;
    const app = await tx.application.findFirst({ where: { tenantId, id, stage: "OFFER" }, select: { id: true } });
    ensure(app, "Offers can only be recorded at the offer stage.");
    const startDate = day(form, "start date");
    const notes = field(form, "offer notes", 1500, false);
    await tx.talentOffer.upsert({
      where: { tenantId_applicationId: { tenantId, applicationId: id } },
      create: { tenantId, applicationId: id, startDate, notes },
      update: { startDate, notes },
    });
    await audit(tx, ws, "Application", id, "OFFER_SAVE", "Recorded the terms of a candidate offer.");
    return "Offer saved.";
  });
}

export async function hireApplicant(slug: string, id: string, form: FormData) {
  await talentAction(slug, "recruiting", detail(slug, id), async (tx, ws) => {
    manage(ws, "recruiting");
    ensure(validId(id), "Invalid application.");
    const tenantId = ws.tenant.id;
    const app = await tx.application.findFirst({
      where: { tenantId, id },
      include: { candidate: true, vacancy: true, offer: true },
    });
    ensure(app, "Application not found.");
    if (app.stage === "HIRED" && app.employeeId) return "This application has already been hired.";
    ensure(app.stage === "PREBOARDING" && app.offer, "Complete the offer and start preboarding before hiring.");
    const pendingTasks = await tx.onboardingTask.count({
      where: { tenantId, case: { applicationId: id, kind: "PREBOARDING" }, state: { not: "COMPLETE" } },
    });
    ensure(pendingTasks === 0, "Finish the candidate’s preboarding tasks before hiring.");
    const filled = await tx.application.count({ where: { tenantId, vacancyId: app.vacancyId, stage: "HIRED" } });
    ensure(filled < app.vacancy.positions, "All positions for this vacancy have been filled.");
    const employeeNumber = field(form, "employee number", 40);
    const employmentType = option(form, "employment type", ["FULL_TIME", "PART_TIME", "CONTRACT", "INTERN"] as const);
    const templateId = idField(form, "onboarding template", false);
    const template = templateId ? await tx.onboardingTemplateVersion.findFirst({
      where: { id: templateId, tenantId, kind: "ONBOARDING" }, select: { id: true, taskNames: true },
    }) : null;
    ensure(!templateId || template, "Select a valid onboarding template.");
    const workEmail = field(form, "work email", 254).toLowerCase();
    ensure(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(workEmail), "Enter a valid work email.");
    const employee = await tx.employee.create({ data: {
      tenantId, employeeNumber, employmentType, workEmail, firstName: app.candidate.firstName,
      lastName: app.candidate.lastName, department: app.vacancy.department, jobTitle: app.vacancy.title,
      location: app.vacancy.location, managerId: app.vacancy.managerId, startDate: app.offer.startDate,
    }, select: { id: true } });
    await tx.application.update({ where: { tenantId, id, stage: "PREBOARDING" }, data: { employeeId: employee.id, stage: "HIRED" } });
    await tx.applicationStageEvent.create({ data: {
      tenantId, applicationId: id, actorId: ws.user.id, stage: "HIRED", note: "Created the linked employee record.",
    } });
    await tx.onboardingCase.create({ data: {
      tenantId, applicationId: id, employeeId: employee.id, templateId: template?.id,
      kind: "ONBOARDING", title: "New employee onboarding",
      tasks: { create: (template ? readLines(template.taskNames) : ["Review the employee handbook", "Confirm first-week orientation"]).map((title, position) => ({ title, position, assigneeId: employee.id })) },
    } });
    await audit(tx, ws, "Application", id, "HIRE", "Converted a candidate application to an employee and onboarding case.");
    await audit(tx, ws, "Employee", employee.id, "CREATE", `Employee ${employeeNumber} was created through recruitment.`);
    return "Employee created and onboarding started.";
  }, [board(slug), `/w/${slug}/onboarding`, `/w/${slug}/people`, `/w/${slug}/home`]);
}
