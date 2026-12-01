import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { saveVacancyTemplate } from "@/modules/talent/recruiting-actions";
import { peopleFor, readLines, talentContext, validId } from "@/modules/talent/server";
import { Empty, Panel, TalentNotice, TalentPage, type TalentSearch } from "@/modules/talent/ui";
import { VacancyForm } from "@/modules/talent/vacancy-form";

export const metadata = { title: "Vacancy templates" };

export default async function VacancyTemplates({ params, searchParams }: {
  params: Promise<{ workspaceSlug: string }>; searchParams: TalentSearch & Promise<{ version?: string }>;
}) {
  const { workspaceSlug: slug } = await params;
  const { workspace, tenantId, manager } = await talentContext(slug, "recruiting");
  if (!manager) notFound();
  const base = `/w/${slug}/recruiting`;
  const { version } = await searchParams;
  const [templates, people] = await Promise.all([
    db.talentVacancyTemplate.findMany({ where: { tenantId }, orderBy: [{ name: "asc" }, { version: "desc" }], take: 100 }),
    peopleFor(workspace, "recruiting"),
  ]);
  const startingPoint = typeof version === "string" && validId(version) ? templates.find((template) => template.id === version) : undefined;
  return (
    <TalentPage title="Vacancy templates" description="Reuse job details and candidate intake questions across vacancies." links={[{ href: base, label: "Recruitment" }]}>
      <TalentNotice search={searchParams} />
      <Panel title="Save a template">
        <p>Reuse a template name to save a new version. Existing vacancies keep their own copy of the job details and questions.</p>
        <VacancyForm action={saveVacancyTemplate.bind(null, slug)} people={people} draft={startingPoint} templateName={startingPoint?.name ?? ""} button="Save template" />
      </Panel>
      <Panel title="Template versions">
        {!templates.length && <Empty>No vacancy templates are saved yet.</Empty>}
        <ul className="activity-list">{templates.map((template) => <li key={template.id}>
          <div><strong>{template.name} v{template.version}</strong><small className="cell-meta">{template.title} · {readLines(template.applicationQuestions).length} intake questions</small></div>
          <div className="header-actions">
            <Link href={`${base}?template=${template.id}`} className="button button-secondary">Use template</Link>
            <Link href={`${base}/templates?version=${template.id}`} className="button button-secondary">Start a revision</Link>
          </div>
        </li>)}</ul>
      </Panel>
    </TalentPage>
  );
}
