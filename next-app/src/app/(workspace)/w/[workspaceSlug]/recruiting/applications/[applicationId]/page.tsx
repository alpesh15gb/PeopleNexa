import { formatInstant, workspaceTimeZone } from "@/lib/time-zone";
import Link from "next/link";
import { notFound } from "next/navigation";
import { hasTenantGrant } from "@/lib/access";
import { db } from "@/lib/db";
import { hireApplicant, moveApplication, saveOffer, scheduleInterview } from "@/modules/talent/recruiting-actions";
import { peopleFor, talentContext, validId } from "@/modules/talent/server";
import { Button, Input, Panel, Select, Staff, TalentNotice, TalentPage, TalentStatus, Textbox, staffName, utcTime, type TalentSearch } from "@/modules/talent/ui";

export const metadata = { title: "Application" };

const stagePaths = {
  APPLIED: ["SCREENING", "REJECTED"], SCREENING: ["INTERVIEW", "REJECTED"],
  INTERVIEW: ["OFFER", "REJECTED"], OFFER: ["PREBOARDING", "REJECTED"],
  PREBOARDING: ["REJECTED"], HIRED: [], REJECTED: [],
} as const;

export default async function ApplicationPage({ params, searchParams }: { params: Promise<{ workspaceSlug: string; applicationId: string }>; searchParams: TalentSearch }) {
  const { workspaceSlug: slug, applicationId: id } = await params;
  const { workspace, tenantId, manager } = await talentContext(slug, "recruiting");
  const zone = await workspaceTimeZone(tenantId);
  if (!validId(id) || !hasTenantGrant(workspace, "recruiting", "read")) notFound();
  const base = `/w/${slug}`;
  const [app, staff, templates] = await Promise.all([
    db.application.findFirst({
      where: { tenantId, id },
      include: { candidate: true, vacancy: { select: { title: true } }, offer: true, events: { orderBy: { createdAt: "asc" } }, interviews: { orderBy: { scheduledAt: "asc" } } },
    }),
    manager ? peopleFor(workspace, "recruiting") : [],
    manager ? db.onboardingTemplateVersion.findMany({ where: { tenantId, kind: "ONBOARDING" }, orderBy: [{ name: "asc" }, { version: "desc" }] }) : [],
  ]);
  if (!app) notFound();
  const name = staffName(app.candidate);
  const transitions = stagePaths[app.stage];
  const answers = Array.isArray(app.answers) ? app.answers.flatMap((item) => (
    item && typeof item === "object" && !Array.isArray(item)
      && typeof item.question === "string" && typeof item.answer === "string"
      ? [{ question: item.question, answer: item.answer }] : []
  )) : [];

  return (
    <TalentPage title={name} description={app.vacancy.title} links={[{ href: `${base}/recruiting`, label: "All applications" }]}>
      <TalentNotice search={searchParams} />
      <Panel title="Application details">
        <dl className="details-grid">
          <div><dt>Stage</dt><dd><TalentStatus value={app.stage} /></dd></div>
          <div><dt>Email</dt><dd>{app.candidate.email}</dd></div>
          <div><dt>Applied</dt><dd>{formatInstant(app.appliedAt, zone)}</dd></div>
          {app.employeeId && <div><dt>Employee record</dt><dd><Link href={`${base}/people/${app.employeeId}`}>Open employee</Link></dd></div>}
        </dl>
        {app.note && <p>{app.note}</p>}
        {answers.length > 0 && <dl className="details-grid">
          {answers.map((item, index) => <div key={index}><dt>{item.question}</dt><dd>{item.answer}</dd></div>)}
        </dl>}
      </Panel>
      {manager && app.stage === "INTERVIEW" && <Panel title="Schedule an interview"><form action={scheduleInterview.bind(null, slug, id)}>
        <div className="form-grid"><Input name="title" label="Interview title" /><Staff staff={staff} name="interviewer" label="Interviewer" /><Input name="interview time" label={`Date and time (${zone})`} type="datetime-local" /></div>
        <div className="form-actions"><Button>Record interview</Button></div>
      </form></Panel>}
      {app.interviews.length > 0 && <Panel title="Interviews">
        <ul className="activity-list">{app.interviews.map((interview) => <li key={interview.id}><strong>{interview.title}</strong><span>{formatInstant(interview.scheduledAt, zone)}</span></li>)}</ul>
      </Panel>}
      {manager && app.stage === "OFFER" && <Panel title="Record the candidate offer"><form action={saveOffer.bind(null, slug, id)}>
        <div className="form-grid"><Input name="start date" label="Start date" type="date" value={app.offer?.startDate.toISOString().slice(0, 10)} /><Textbox name="offer notes" label="Offer notes" maxLength={1500} required={false} value={app.offer?.notes} /></div>
        <div className="form-actions"><Button>Save offer</Button></div>
      </form></Panel>}
      {manager && transitions.length > 0 && <Panel title="Move candidate"><form action={moveApplication.bind(null, slug, id)}>
        <input type="hidden" name="current stage" value={app.stage} />
        <div className="form-grid">
          <Select name="stage" label="Next stage" values={transitions.map((stage) => ({ value: stage, label: stageLabels[stage] ?? stage }))} />
          <Input name="note" label="Stage note" maxLength={1000} required={false} />
        </div>
        <div className="form-actions"><Button>Move candidate</Button></div>
      </form></Panel>}
      {manager && app.stage === "PREBOARDING" && <Panel title="Hire into People Nexa">
        <p>Complete the candidate’s tasks in <Link href={`${base}/onboarding`}>Onboarding</Link> before creating an employee.</p>
        <form action={hireApplicant.bind(null, slug, id)}>
          <div className="form-grid">
            <Input name="employee number" label="Employee number" maxLength={40} />
            <Input name="work email" label="Work email" type="email" maxLength={254} />
            <Select name="employment type" label="Employment type" values={[{ value: "FULL_TIME", label: "Full time" }, { value: "PART_TIME", label: "Part time" }, { value: "CONTRACT", label: "Contract" }, { value: "INTERN", label: "Intern" }]} />
            <Select name="onboarding template" label="Onboarding template" required={false} placeholder="Use the default checklist" values={templates.map((item) => ({ value: item.id, label: `${item.name} (v${item.version})` }))} />
          </div>
          <div className="form-actions"><Button>Create employee</Button></div>
        </form>
      </Panel>}
      <Panel title="Stage history">
        <ul className="activity-list">{app.events.map((event) => <li key={event.id}><div><TalentStatus value={event.stage} /> {event.note}</div><small>{formatInstant(event.createdAt, zone)}</small></li>)}</ul>
      </Panel>
    </TalentPage>
  );
}

const stageLabels: Record<string, string> = {
  SCREENING: "Screening", INTERVIEW: "Interview", OFFER: "Offer made", HIRED: "Hired", REJECTED: "Not progressing (rejected)", WITHDRAWN: "Withdrawn",
};
