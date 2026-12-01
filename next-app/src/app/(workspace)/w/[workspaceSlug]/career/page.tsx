import Link from "next/link";
import { db } from "@/lib/db";
import { employeeDate } from "@/lib/presentation";
import { createDevelopmentPlan, updateDevelopmentPlan } from "@/modules/talent/development-actions";
import { peopleFor, talentContext } from "@/modules/talent/server";
import { Button, Empty, Input, Panel, Select, Staff, TalentNotice, TalentPage, TalentStatus, Textbox, staffName, type TalentSearch } from "@/modules/talent/ui";

export const metadata = { title: "Career development" };

export default async function Career({ params, searchParams }: { params: Promise<{ workspaceSlug: string }>; searchParams: TalentSearch }) {
  const { workspaceSlug: slug } = await params;
  const { workspace, tenantId, manager } = await talentContext(slug, "career");
  const memberId = workspace.membership.employeeId;
  const [staff, goals] = await Promise.all([
    peopleFor(workspace, "career"),
    manager ? db.goal.findMany({ where: { tenantId, state: { in: ["APPROVED", "COMPLETE"] } }, select: { id: true, title: true, employeeId: true }, orderBy: { title: "asc" }, take: 150 }) : [],
  ]);
  const names = new Map(staff.map((employee) => [employee.id, staffName(employee)]));
  const links = [{ href: `/w/${slug}/goals`, label: "Goals" }];
  if (manager) links.push({ href: `/w/${slug}/career/matrix`, label: "Nine-box matrix" });
  const plans = await db.developmentPlan.findMany({
    where: { tenantId, ...(manager ? {} : { OR: [{ employeeId: { in: staff.map((employee) => employee.id) }, state: { not: "DRAFT" } }, ...(memberId ? [{ coachId: memberId }] : [])] }) },
    orderBy: [{ dueDate: "asc" }, { id: "asc" }], take: 100,
    include: { objectives: { orderBy: { id: "asc" } } },
  });

  return (
    <TalentPage title="Career development" description="Build development plans with measurable objectives." links={links}>
      <TalentNotice search={searchParams} />
      {manager && <Panel title="Create a development plan">
        <form action={createDevelopmentPlan.bind(null, slug)}>
          <div className="form-grid">
            <Input name="plan name" label="Plan name" />
            <Select name="focus" label="Plan focus" values={["Current role", "Future role", "General development"].map((value) => ({ value, label: value }))} />
            <Staff staff={staff} /><Staff staff={staff} name="coach" label="Coach" />
            <Input name="due date" label="Due date" type="date" />
            <Select name="linked goal" label="Link the employee’s approved goal" placeholder="None" required={false} values={goals.map((goal) => ({ value: goal.id, label: `${goal.title} · ${names.get(goal.employeeId) ?? "Employee"}` }))} />
            <Textbox name="objectives" label="New objectives, one per line" />
          </div>
          <div className="form-actions"><Button>Save plan draft</Button></div>
        </form>
      </Panel>}
      {!plans.length && <Panel title="Development plans"><Empty>No development plans are available.</Empty></Panel>}
      {plans.map((plan) => {
        const coach = Boolean(memberId && memberId === plan.coachId);
        const owner = Boolean(memberId && memberId === plan.employeeId);
        const canClose = plan.state === "ACTIVE" && plan.objectives.every((objective) => objective.completedAt);
        return <Panel key={plan.id} title={plan.title}>
          <div className="header-actions"><TalentStatus value={plan.state} /><small>{plan.focus} · Due {employeeDate(plan.dueDate)}</small></div>
          <dl className="details-grid">
            <div><dt>Employee</dt><dd>{names.get(plan.employeeId) ?? (owner ? "You" : "Assigned employee")}</dd></div>
            <div><dt>Coach</dt><dd>{plan.coachId ? names.get(plan.coachId) ?? (coach ? "You" : "Assigned coach") : "Unassigned"}</dd></div>
          </dl>
          <ul className="activity-list">{plan.objectives.map((objective) => <li key={objective.id}>
            <div><strong>{objective.title}</strong>{objective.goalId && <small className="cell-meta"><Link href={`/w/${slug}/goals`}>Linked goal</Link></small>}</div>
            {objective.completedAt && <TalentStatus value="COMPLETE" />}
            {!objective.completedAt && plan.state === "ACTIVE" && (manager || owner || coach) && <form action={updateDevelopmentPlan.bind(null, slug, plan.id)}>
              <input type="hidden" name="plan action" value="OBJECTIVE" />
              <input type="hidden" name="objective" value={objective.id} />
              <Button secondary>Mark complete</Button>
            </form>}
          </li>)}</ul>
          {(manager || coach) && (plan.state === "DRAFT" || canClose) && <form className="form-actions" action={updateDevelopmentPlan.bind(null, slug, plan.id)}>
            <input type="hidden" name="plan action" value={canClose ? "COMPLETE" : "ACTIVATE"} />
            <Button>{canClose ? "Complete plan" : "Activate plan"}</Button>
          </form>}
        </Panel>;
      })}
    </TalentPage>
  );
}
