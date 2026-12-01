"use server";

import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { audit, checkChanged, FormError, formAction, idField, requireManage, textField } from "./shared";

export async function createSurvey(slug: string, form: FormData) {
  await formAction(slug, "surveys", "surveys", async (workspace) => {
    requireManage(workspace, "surveys");
    const title = textField(form, "title", 100);
    const prompts = textField(form, "questions", 1800).split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    if (!prompts.length || prompts.length > 12 || prompts.some((prompt) => prompt.length > 160)) {
      throw new FormError("Enter 1–12 questions, each up to 160 characters.");
    }
    await db.$transaction(async (tx) => {
      const survey = await tx.surveyCampaign.create({ data: { tenantId: workspace.tenant.id, title, draftPrompts: prompts, anonymous: form.get("anonymous") === "on" } });
      await tx.auditEvent.create({ data: audit(workspace, "SURVEY", survey.id, "CREATE", "Created a survey draft.") });
    });
  });
}

export async function changeSurveyState(slug: string, form: FormData) {
  await formAction(slug, "surveys", "surveys", async (workspace) => {
    requireManage(workspace, "surveys");
    const id = idField(form);
    const command = textField(form, "command", 12);
    if (command !== "publish" && command !== "close") throw new FormError("Choose a valid survey action.");
    const tenantId = workspace.tenant.id;
    await db.$transaction(async (tx) => {
      const where = { id, tenantId, state: command === "publish" ? "DRAFT" : "LIVE" };
      const survey = await tx.surveyCampaign.findFirst({ where });
      if (!survey) throw new FormError("The survey is no longer in this state.");
      checkChanged((await tx.surveyCampaign.updateMany({ where, data: { state: command === "publish" ? "LIVE" : "CLOSED" } })).count);
      if (command === "publish") {
        await tx.surveyVersion.create({ data: { tenantId, campaignId: id, prompts: survey.draftPrompts, anonymous: survey.anonymous } });
      }
      await tx.auditEvent.create({ data: audit(workspace, "SURVEY", id, command.toUpperCase(), command === "publish" ? "Published a survey." : "Closed a survey.") });
    });
  });
}

export async function submitSurvey(slug: string, form: FormData) {
  await formAction(slug, "surveys", "surveys", async (workspace) => {
    const id = idField(form);
    const tenantId = workspace.tenant.id;
    try {
      await db.$transaction(async (tx) => {
        const locked = await tx.$queryRaw<{ id: string }[]>`
          SELECT "id" FROM "SurveyCampaign" WHERE "id" = ${id}::uuid AND "tenantId" = ${tenantId}::uuid AND "state" = 'LIVE' FOR UPDATE
        `;
        if (!locked.length) throw new FormError("This survey is closed.");
        const version = await tx.surveyVersion.findUniqueOrThrow({ where: { tenantId_campaignId: { tenantId, campaignId: id } } });
        const scores = version.prompts.map((_, index) => Number(textField(form, `score-${index}`, 1)));
        if (scores.some((score) => ![1, 2, 3, 4, 5].includes(score))) throw new FormError("Choose a rating from 1 to 5 for every question.");
        await tx.surveyParticipation.create({ data: { tenantId, campaignId: id, membershipId: workspace.membership.id } });
        await tx.surveyResponse.create({ data: { tenantId, versionId: version.id, respondentId: version.anonymous ? null : workspace.membership.id, scores } });
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") throw new FormError("You have already responded to this survey.");
      throw error;
    }
  });
}
