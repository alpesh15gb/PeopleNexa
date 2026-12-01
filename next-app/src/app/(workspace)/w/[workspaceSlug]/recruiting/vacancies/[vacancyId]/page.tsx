import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { saveVacancyDraft } from "@/modules/talent/recruiting-actions";
import { peopleFor, talentContext, validId } from "@/modules/talent/server";
import { Panel, TalentNotice, TalentPage, type TalentSearch } from "@/modules/talent/ui";
import { vacancyDraftRevision } from "@/modules/talent/vacancy";
import { VacancyForm } from "@/modules/talent/vacancy-form";

export const metadata = { title: "Edit vacancy draft" };

export default async function VacancyPage({ params, searchParams }: { params: Promise<{ workspaceSlug: string; vacancyId: string }>; searchParams: TalentSearch }) {
  const { workspaceSlug: slug, vacancyId } = await params;
  const { workspace, tenantId, manager } = await talentContext(slug, "recruiting");
  if (!manager || !validId(vacancyId)) notFound();
  const [vacancy, people] = await Promise.all([
    db.vacancy.findFirst({ where: { tenantId, id: vacancyId, state: "DRAFT" } }),
    peopleFor(workspace, "recruiting"),
  ]);
  if (!vacancy) notFound();
  const save = saveVacancyDraft.bind(null, slug, vacancy.id, vacancyDraftRevision(vacancy));
  return <TalentPage title="Edit vacancy draft" description="Update the posting and intake questions before publishing." links={[{ href: `/w/${slug}/recruiting`, label: "All vacancies" }]}>
    <TalentNotice search={searchParams} />
    <Panel title={vacancy.title}><VacancyForm action={save} people={people} draft={vacancy} button="Save vacancy draft" /></Panel>
  </TalentPage>;
}
