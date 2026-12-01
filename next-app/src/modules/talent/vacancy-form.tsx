import { readLines, type TalentPerson } from "./server";
import { Button, Input, Staff, Textbox } from "./ui";
import type { VacancyDraft } from "./vacancy";

export function VacancyForm({ action, people, draft, button, templateName, templateId }: {
  action: (formData: FormData) => Promise<void>; people: TalentPerson[]; draft?: VacancyDraft | null; button: string;
  templateName?: string; templateId?: string;
}) {
  return <form action={action}>
    {templateId && <input type="hidden" name="source template" value={templateId} />}
    <div className="form-grid">
      {templateName !== undefined && <Input name="template name" label="Template name" value={templateName} />}
      <Input name="title" label="Job title" value={draft?.title} />
      <Input name="department" label="Department" value={draft?.department} />
      <Input name="location" label="Location" value={draft?.location} />
      <Input name="positions" label="Positions" type="number" min={1} max={250} value={draft?.positions ?? 1} />
      <Staff staff={people} name="hiring manager" label="Hiring manager" required={false} value={draft?.managerId ?? ""} />
      <Textbox name="description" label="Public description" value={draft?.description} />
      <Textbox name="application questions" label="Application questions, one per line" required={false} value={draft ? readLines(draft.applicationQuestions).join("\n") : undefined} />
    </div>
    <div className="form-actions"><Button>{button}</Button></div>
  </form>;
}
