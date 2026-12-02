import { formatInstant, workspaceTimeZone } from "@/lib/time-zone";
import { db } from "@/lib/db";
import { assignTraining, completeTraining, createCourse, createTrainingSession, publishTraining } from "@/modules/talent/people-growth-actions";
import { peopleFor, talentContext } from "@/modules/talent/server";
import { Button, Empty, Input, Panel, Select, Staff, TalentNotice, TalentPage, TalentStatus, Textbox, utcTime, type TalentSearch } from "@/modules/talent/ui";

export const metadata = { title: "Training" };

export default async function Training({ params, searchParams }: { params: Promise<{ workspaceSlug: string }>; searchParams: TalentSearch }) {
  const { workspaceSlug: slug } = await params;
  const { workspace, tenantId, manager } = await talentContext(slug, "training");
  const zone = await workspaceTimeZone(tenantId);
  const employeeId = workspace.membership.employeeId;
  const now = new Date();
  const [courses, sessions, staff, departments, mine] = await Promise.all([
    db.course.findMany({ where: { tenantId, ...(manager ? {} : { sessions: { some: { state: "PUBLISHED" } } }) }, orderBy: { title: "asc" }, take: 100 }),
    manager ? db.trainingSession.findMany({ where: { tenantId }, orderBy: { startsAt: "desc" }, take: 100, include: { course: { select: { title: true } }, _count: { select: { assignments: true } } } }) : [],
    manager ? peopleFor(workspace, "training") : [],
    manager ? db.employee.findMany({ where: { tenantId, status: "ACTIVE" }, select: { department: true }, distinct: ["department"], orderBy: { department: "asc" } }) : [],
    employeeId ? db.trainingAssignment.findMany({ where: { tenantId, employeeId, session: { state: { not: "DRAFT" } } }, orderBy: { session: { startsAt: "desc" } }, take: 100, include: { session: true } }) : [],
  ]);

  return (
    <TalentPage title="Training" description={manager ? "Plan sessions, assign employees, and track participation." : "See the training you are booked on and browse available courses."}>
      <TalentNotice search={searchParams} />
      {manager && <div className="form-grid">
        <Panel title="Create a course"><form action={createCourse.bind(null, slug)}>
          <div className="page-stack"><Input name="course name" label="Course name" /><Textbox name="course description" label="Description" maxLength={1500} /></div>
          <div className="form-actions"><Button>Create course</Button></div>
        </form></Panel>
        <Panel title="Plan a training session">
          {!courses.length ? <Empty>Create a course to plan its first session.</Empty> : <form action={createTrainingSession.bind(null, slug)}>
            <div className="form-grid">
              <Select name="course" label="Course" values={courses.map((course) => ({ value: course.id, label: course.title }))} />
              <Input name="session name" label="Session name" />
              <Input name="location" label="Location or delivery method" />
              <Staff staff={staff} name="trainer" label="Trainer" required={false} placeholder="Unassigned" />
              <Input name="start time" label={`Starts (${zone})`} type="datetime-local" />
              <Input name="end time" label={`Ends (${zone})`} type="datetime-local" />
            </div>
            <div className="form-actions"><Button>Save session draft</Button></div>
          </form>}
        </Panel>
      </div>}
      <Panel title="My training">
        {!mine.length && <Empty>You don’t have any published training assignments.</Empty>}
        <ul className="activity-list">{mine.map((item) => <li key={item.id}>
          <div><strong>{item.session.title}</strong><small className="cell-meta">{formatInstant(item.session.startsAt, zone)} · {item.session.location}</small></div>
          {item.completedAt ? <TalentStatus value="COMPLETE" /> : item.session.endsAt <= now ? (
            <form className="role-assignment" action={completeTraining.bind(null, slug, item.id)}>
              <input type="hidden" name="response" value="COMPLETE" />
              <Input name="rating" label="Rating" type="number" min={1} max={5} />
              <Input name="feedback" label="Feedback" maxLength={1200} required={false} />
              <Button secondary>Complete training</Button>
            </form>
          ) : item.confirmedAt ? <TalentStatus value="CONFIRMED" /> : item.session.state === "PUBLISHED" ? (
            <form action={completeTraining.bind(null, slug, item.id)}><input type="hidden" name="response" value="CONFIRM" /><Button secondary>Confirm participation</Button></form>
          ) : <TalentStatus value="CLOSED" />}
        </li>)}</ul>
      </Panel>
      {manager && <Panel title="Training sessions">
        {!sessions.length && <Empty>Training sessions will appear here after you create them.</Empty>}
        <ul className="activity-list">{sessions.map((session) => <li key={session.id}>
          <div><strong>{session.title}</strong> <TalentStatus value={session.state} /><small className="cell-meta">{session.course.title} · {formatInstant(session.startsAt, zone)} · {session._count.assignments} {session._count.assignments === 1 ? "participant" : "participants"}</small></div>
          {session.state !== "CLOSED" && <div className="header-actions">
            <form className="role-assignment" action={assignTraining.bind(null, slug, session.id)}>
              <Staff staff={staff} name="participant" label="Participant" required={false} />
              <Select name="department" label="Or assign a department" required={false} values={departments.map(({ department }) => ({ value: department, label: department }))} />
              <Button secondary>Assign participants</Button>
            </form>
            <form action={publishTraining.bind(null, slug, session.id)}>
              <input type="hidden" name="session action" value={session.state === "DRAFT" ? "PUBLISH" : "CLOSE"} />
              <Button secondary>{session.state === "DRAFT" ? "Publish session" : "Close session"}</Button>
            </form>
          </div>}
        </li>)}</ul>
      </Panel>}
      <Panel title="Course catalog">
        {!courses.length && <Empty>No courses are available.</Empty>}
        <ul className="activity-list">{courses.map((course) => <li key={course.id}><div><strong>{course.title}</strong><p className="cell-meta">{course.description}</p></div></li>)}</ul>
      </Panel>
    </TalentPage>
  );
}
