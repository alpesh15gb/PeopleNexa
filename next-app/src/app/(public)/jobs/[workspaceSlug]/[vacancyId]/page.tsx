import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { applyForVacancy } from "@/modules/talent/recruiting-actions";
import { readLines, validId } from "@/modules/talent/server";
import { Button, Input, Panel, TalentNotice, TalentPage, Textbox, type TalentSearch } from "@/modules/talent/ui";

export const metadata = { title: "Apply for a job" };
export const dynamic = "force-dynamic";

export default async function Posting({ params, searchParams }: { params: Promise<{ workspaceSlug: string; vacancyId: string }>; searchParams: TalentSearch }) {
  const { workspaceSlug: slug, vacancyId } = await params;
  if (!validId(vacancyId)) notFound();
  const tenant = await db.tenant.findUnique({ where: { slug }, select: { id: true, name: true } });
  if (!tenant) notFound();
  const job = await db.vacancy.findFirst({
    where: { id: vacancyId, tenantId: tenant.id, state: "PUBLISHED" },
    select: { title: true, description: true, department: true, location: true, positions: true, applicationQuestions: true, _count: { select: { applications: { where: { stage: "HIRED" } } } } },
  });
  if (!job || job._count.applications >= job.positions) notFound();
  const submitted = (await searchParams).notice === "Application received.";
  return (
    <main className="workspace-content">
      <TalentPage title={job.title} description={`${tenant.name} · ${job.department} · ${job.location}`} links={[{ href: `/jobs/${slug}`, label: "All openings" }]}>
        {!submitted && <TalentNotice search={searchParams} />}
        {submitted && <Panel title="Thank you for applying">
          <p>We received your application for {job.title}. The hiring team will review it and contact you by email.</p>
        </Panel>}
        <Panel title="About the role"><p>{job.description}</p></Panel>
        {!submitted && <Panel title="Submit an application">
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
        </Panel>}
      </TalentPage>
    </main>
  );
}
