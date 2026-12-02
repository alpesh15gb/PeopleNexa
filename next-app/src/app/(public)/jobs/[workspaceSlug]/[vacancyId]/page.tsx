import Link from "next/link";
import { notFound } from "next/navigation";
import type { ModuleQuery } from "@/components/module-ui";
import { db } from "@/lib/db";
import { applyForVacancy } from "@/modules/talent/recruiting-actions";
import { readLines, validId } from "@/modules/talent/server";
import { Button, Input, Panel, TalentNotice, TalentPage, Textbox } from "@/modules/talent/ui";

export const metadata = { title: "Apply for a job" };
export const dynamic = "force-dynamic";

export default async function Posting({ params, searchParams }: { params: Promise<{ workspaceSlug: string; vacancyId: string }>; searchParams: ModuleQuery }) {
  const { workspaceSlug: slug, vacancyId } = await params;
  if (!validId(vacancyId)) notFound();
  const tenant = await db.tenant.findUnique({ where: { slug }, select: { id: true, name: true } });
  if (!tenant) notFound();
  const job = await db.vacancy.findFirst({
    where: { id: vacancyId, tenantId: tenant.id, state: "PUBLISHED" },
    select: { title: true, description: true, department: true, location: true, positions: true, applicationQuestions: true, _count: { select: { applications: { where: { stage: "HIRED" } } } } },
  });
  if (!job || job._count.applications >= job.positions) return <main className="workspace-content">
    <TalentPage title="Position unavailable" description="Explore current vacancies on the careers page."
      links={[{ href: `/jobs/${slug}`, label: "All openings" }]}><></></TalentPage>
  </main>;
  if ((await searchParams).submitted === "1") return <main className="workspace-content">
    <TalentPage title="Application received" description={`Thank you for applying for ${job.title}.`}>
      <div className="header-actions"><Link className="button button-primary" href={`/jobs/${slug}`}>Back to open positions</Link></div>
    </TalentPage>
  </main>;
  return (
    <main className="workspace-content">
      <TalentPage title={job.title} description={`${tenant.name} · ${job.department} · ${job.location}`} links={[{ href: `/jobs/${slug}`, label: "All openings" }]}>
        <TalentNotice search={searchParams} />
        <Panel title="About the role"><p>{job.description}</p></Panel>
        <Panel title="Submit an application">
          <form action={applyForVacancy.bind(null, slug, vacancyId)}>
            <div className="form-grid">
              <Input name="first name" label="First name" maxLength={80} />
              <Input name="last name" label="Last name" maxLength={80} />
              <Input name="email" label="Email" type="email" maxLength={254} />
              <Textbox name="application note" label="Anything else you'd like to add? (optional)" required={false} />
              {readLines(job.applicationQuestions).map((question, index) => <Textbox key={index} name={`answer ${index + 1}`} label={question} maxLength={1200} />)}
            </div>
            <div hidden><input name="website" tabIndex={-1} autoComplete="off" aria-hidden="true" /></div>
            <label><input type="checkbox" name="consent" required /> I agree that the hiring team can review my application details for this vacancy.</label>
            <div className="form-actions"><Button>Submit application</Button></div>
          </form>
        </Panel>
      </TalentPage>
    </main>
  );
}
