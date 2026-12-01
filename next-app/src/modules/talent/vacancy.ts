import "server-only";

import { createHash } from "node:crypto";
import type { Vacancy } from "@prisma/client";
import { field, idField, integer, lines } from "./server";

export type VacancyDraft = Pick<Vacancy, "title" | "department" | "location" | "positions" | "managerId" | "description" | "applicationQuestions">;

export function vacancyDraftRevision(draft: VacancyDraft) {
  return createHash("sha256").update(JSON.stringify([
    draft.title, draft.department, draft.location, draft.positions, draft.managerId, draft.description, draft.applicationQuestions,
  ])).digest("hex");
}

export function vacancyInput(form: FormData) {
  return {
    title: field(form, "title"),
    department: field(form, "department"),
    location: field(form, "location"),
    positions: integer(form, "positions", 1, 250),
    managerId: idField(form, "hiring manager", false),
    description: field(form, "description", 3500),
    applicationQuestions: field(form, "application questions", 3500, false) ? lines(form, "application questions") : [],
  };
}
