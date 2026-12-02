import { db } from "@/lib/db";
import { createOnboardingEvent, createOnboardingTemplate, updateOnboardingTask } from "@/modules/talent/people-growth-actions";
import { peopleFor, readLines, talentContext } from "@/modules/talent/server";
import { Button, Empty, Input, Panel, Select, Staff, TalentNotice, TalentPage, TalentStatus, Textbox, staffName, type TalentSearch } from "@/modules/talent/ui";

export const metadata = { title: "Onboarding" };

export default async function Onboarding({ params, searchParams }: {
  params: Promise<{ workspaceSlug: string }>; searchParams: TalentSearch;
}) {
  const { workspaceSlug: slug } = await params;
  const { workspace, tenantId, manager } = await talentContext(slug, "onboarding");
  const employeeId = workspace.membership.employeeId ?? "";
  const scope = manager ? {} : { tasks: { some: { assigneeId: employeeId || "00000000-0000-0000-0000-000000000000" } } };
  const [cases, templates, staff] = await Promise.all([
    db.onboardingCase.findMany({
      where: { tenantId, ...scope }, orderBy: { createdAt: "desc" }, take: 100,
      select: { id: true, title: true, kind: true, employeeId: true, completedAt: true, applicationId: true,
        tasks: { where: manager ? { tenantId } : { tenantId, assigneeId: employeeId || "00000000-0000-0000-0000-000000000000" }, orderBy: [{ position: "asc" }, { id: "asc" }] },
      },
    }),
    manager ? db.onboardingTemplateVersion.findMany({ where: { tenantId }, orderBy: [{ name: "asc" }, { version: "desc" }] }) : [],
    manager ? peopleFor(workspace, "onboarding") : [],
  ]);
  const names = new Map(staff.map((person) => [person.id, staffName(person)]));
  const applicationIds = cases.map((item) => item.applicationId).filter((id): id is string => !!id);
  const applicants = manager && applicationIds.length ? await db.application.findMany({
    where: { tenantId, id: { in: applicationIds } },
    select: { id: true, candidate: { select: { firstName: true, lastName: true } } },
  }) : [];
  const candidateNames = new Map(applicants.map((item) => [item.id, staffName(item.candidate)]));

  return (
    <TalentPage title="Onboarding" description={manager ? "Manage preboarding, onboarding, and offboarding checklists." : "Your onboarding and offboarding tasks. Tick each one off as you finish it."}>
      <TalentNotice search={searchParams} />
      {manager && <div className="form-grid">
        <Panel title="Save a checklist template"><form action={createOnboardingTemplate.bind(null, slug)}>
          <div className="page-stack">
            <Input name="template name" label="Template name" />
            <Select name="event type" label="Event type" values={[{ value: "PREBOARDING", label: "Preboarding" }, { value: "ONBOARDING", label: "Onboarding" }, { value: "OFFBOARDING", label: "Offboarding" }]} />
            <Textbox name="checklist" label="Checklist tasks, one per line" />
          </div>
          <div className="form-actions"><Button>Save template</Button></div>
        </form></Panel>
        <Panel title="Open an event">
          {templates.length === 0 ? <Empty>Save a checklist template to open an event.</Empty> : <form action={createOnboardingEvent.bind(null, slug)}>
            <div className="page-stack">
              <Input name="event name" label="Event name" />
              <Staff staff={staff} />
              <Staff staff={staff} name="assignee" label="Task assignee" required={false} placeholder="Assign tasks to the employee" />
              <Select name="checklist template" label="Checklist template" values={templates.map((template) => ({ value: template.id, label: `${template.name} (v${template.version}, ${readLines(template.taskNames).length} tasks)` }))} />
            </div>
            <div className="form-actions"><Button>Open event</Button></div>
          </form>}
        </Panel>
      </div>}
      {!cases.length && <Panel title={manager ? "Events" : "My tasks"}><Empty>No assigned checklists yet.</Empty></Panel>}
      {cases.map((item) => (
        <Panel key={item.id} title={item.title}>
          <div className="header-actions">
            <TalentStatus value={item.kind} />
            <TalentStatus value={item.completedAt ? "COMPLETE" : "IN_PROGRESS"} />
            {item.employeeId && names.get(item.employeeId)}
            {manager && item.applicationId && candidateNames.get(item.applicationId)}
          </div>
          <div className="table-wrap"><table className="data-table">
            <thead><tr><th>Task</th><th>Assignee</th><th>Status</th><th>Action</th></tr></thead>
            <tbody>{item.tasks.map((task) => <tr key={task.id}>
              <td>{task.title}{task.note && <small className="cell-meta">{task.note}</small>}</td>
              <td>{task.assigneeId ? names.get(task.assigneeId) ?? "You" : "HR team"}</td>
              <td><TalentStatus value={task.state} /></td>
              <td>{task.state !== "COMPLETE" && <div className="leave-decision">
                <form action={updateOnboardingTask.bind(null, slug, task.id)}>
                  <input type="hidden" name="previous status" value={task.state} />
                  <input type="hidden" name="task status" value="COMPLETE" />
                  <input type="hidden" name="task note" value={task.note} />
                  <Button>Mark done</Button>
                </form>
                <details><summary>Put on hold or add a note</summary>
                  <form className="module-form" action={updateOnboardingTask.bind(null, slug, task.id)}>
                    <input type="hidden" name="previous status" value={task.state} />
                    <Select name="task status" label="Status" value={task.state} values={[{ value: "INCOMPLETE", label: "Not started / in progress" }, { value: "ON_HOLD", label: "On hold" }, { value: "COMPLETE", label: "Done" }]} />
                    <Input name="task note" label="Note" required={false} maxLength={1000} value={task.note} />
                    <Button secondary>Save</Button>
                  </form>
                </details>
              </div>}</td>
            </tr>)}</tbody>
          </table></div>
        </Panel>
      ))}
    </TalentPage>
  );
}
