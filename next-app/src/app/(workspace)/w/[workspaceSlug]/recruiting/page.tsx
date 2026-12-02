import { formatInstant, workspaceTimeZone } from "@/lib/time-zone";
import Link from "next/link";
import { notFound } from "next/navigation";
import { hasTenantGrant } from "@/lib/access";
import { db } from "@/lib/db";
import { createVacancy, setVacancyState } from "@/modules/talent/recruiting-actions";
import { peopleFor, talentContext, validId } from "@/modules/talent/server";
import { Button, Empty, Panel, TalentNotice, TalentPage, TalentStatus, staffName, utcTime, type TalentSearch } from "@/modules/talent/ui";
import { VacancyForm } from "@/modules/talent/vacancy-form";

export const metadata = { title: "Recruitment" };

export default async function Recruiting({ params, searchParams }: { params: Promise<{ workspaceSlug: string }>; searchParams: TalentSearch & Promise<{ template?: string; copy?: string }> }) {
  const { workspaceSlug: slug } = await params;
  const { workspace, tenantId, manager } = await talentContext(slug, "recruiting");
  const zone = await workspaceTimeZone(tenantId);
  if (!hasTenantGrant(workspace, "recruiting", "read")) notFound();
  const base = `/w/${slug}/recruiting`;
  const { template: templateId, copy: copyId } = await searchParams;
  const [vacancies, applications, people, template, copy] = await Promise.all([
    db.vacancy.findMany({ where: { tenantId }, orderBy: { createdAt: "desc" }, take: 100, include: { _count: { select: { applications: true } } } }),
    db.application.findMany({
      where: { tenantId }, orderBy: { appliedAt: "desc" }, take: 100,
      select: { id: true, stage: true, appliedAt: true, vacancy: { select: { title: true } }, candidate: { select: { firstName: true, lastName: true } } },
    }),
    manager ? peopleFor(workspace, "recruiting") : [],
    manager && typeof templateId === "string" && validId(templateId) ? db.talentVacancyTemplate.findFirst({ where: { tenantId, id: templateId } }) : null,
    manager && typeof copyId === "string" && validId(copyId) ? db.vacancy.findFirst({ where: { tenantId, id: copyId } }) : null,
  ]);
  const initial = template ?? copy;
  const links = [{ href: `/jobs/${slug}`, label: "Public careers page" }];
  if (manager) links.push({ href: `${base}/templates`, label: "Vacancy templates" });

  return (
    <TalentPage title="Recruitment" description="Publish vacancies and move candidates through hiring." links={links}>
      <TalentNotice search={searchParams} />
      {manager && <Panel title="Create a vacancy">
        {initial && <p>Starting from {template ? `${template.name} v${template.version}` : copy?.title}. <Link href={base}>Start with a blank draft</Link></p>}
        <VacancyForm action={createVacancy.bind(null, slug)} people={people} draft={initial} templateId={template?.id} button="Create draft" />
      </Panel>}
      <Panel title="Vacancies">
        {!vacancies.length && <Empty>No vacancies have been created.</Empty>}
        {vacancies.length > 0 && <div className="table-wrap"><table className="data-table">
          <thead><tr><th>Job</th><th>Location</th><th>Applications</th><th>Status</th><th>Actions</th></tr></thead>
          <tbody>{vacancies.map((job) => <tr key={job.id}>
            <td><strong>{job.title}</strong><small className="cell-meta">{job.department} · {job.positions} {job.positions === 1 ? "opening" : "openings"}</small></td>
            <td>{job.location}</td><td>{job._count.applications}</td><td><TalentStatus value={job.state} /></td>
            <td><div className="header-actions">
              {job.state === "PUBLISHED" && <Link href={`/jobs/${slug}/${job.id}`}>View posting</Link>}
              {manager && <Link href={`${base}?copy=${job.id}`}>Copy vacancy</Link>}
              {manager && job.state === "DRAFT" && <Link href={`${base}/vacancies/${job.id}`}>Edit draft</Link>}
              {manager && job.state !== "CLOSED" && <form action={setVacancyState.bind(null, slug, job.id, job.state === "DRAFT" ? "PUBLISHED" : "CLOSED")}><Button secondary>{job.state === "DRAFT" ? "Publish vacancy" : "Close vacancy"}</Button></form>}
            </div></td>
          </tr>)}</tbody>
        </table></div>}
      </Panel>
      <Panel title="Recent applications">
        {!applications.length && <Empty>Applications will appear here after candidates apply.</Empty>}
        {applications.length > 0 && <div className="table-wrap"><table className="data-table">
          <thead><tr><th>Candidate</th><th>Vacancy</th><th>Stage</th><th>Applied</th></tr></thead>
          <tbody>{applications.map((app) => <tr key={app.id}>
            <td><Link href={`${base}/applications/${app.id}`}>{staffName(app.candidate)}</Link></td>
            <td>{app.vacancy.title}</td><td><TalentStatus value={app.stage} /></td><td>{formatInstant(app.appliedAt, zone)}</td>
          </tr>)}</tbody>
        </table></div>}
      </Panel>
    </TalentPage>
  );
}
