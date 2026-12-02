import { db } from "@/lib/db";
import { employeeDate } from "@/lib/presentation";
import { changeReviewCycle, createReviewCycle, saveReviewTemplate } from "./review-actions";
import { Button, Empty, Input, Panel, Select, TalentStatus, Textbox, staffName } from "./ui";

export async function FormalReviewSetup({ slug, tenantId }: { slug: string; tenantId: string }) {
  const [templates, cycles, employees] = await Promise.all([
    db.talentReviewTemplate.findMany({
      where: { tenantId, kind: "PERFORMANCE" }, orderBy: [{ name: "asc" }, { version: "desc" }], take: 100,
    }),
    db.talentReviewCycle.findMany({
      where: { tenantId, kind: "PERFORMANCE" }, orderBy: [{ dueDate: "desc" }, { id: "asc" }], take: 100,
      include: { _count: { select: { reviews: true } }, template: { select: { name: true, version: true } } },
    }),
    db.employee.findMany({
      where: { tenantId, status: "ACTIVE" }, orderBy: [{ lastName: "asc" }, { firstName: "asc" }, { id: "asc" }],
      select: { id: true, firstName: true, lastName: true },
    }),
  ]);

  return <>
    <div className="form-grid">
      <Panel title="Review templates">
        <form action={saveReviewTemplate.bind(null, slug, "PERFORMANCE")}>
          <div className="page-stack">
            <Input name="template name" label="Template name" />
            <Textbox name="questions" label="Review questions, one per line" />
          </div>
          <div className="form-actions"><Button>Save template version</Button></div>
        </form>
      </Panel>
      <Panel title="Create a review cycle">
        {!templates.length || !employees.length ? <Empty>Save a template and add active employees to create a cycle.</Empty> :
          <form action={createReviewCycle.bind(null, slug, "PERFORMANCE")}>
            <div className="page-stack">
              <Input name="cycle name" label="Cycle name" />
              <Select name="template" label="Review template" values={templates.map((template) => ({
                value: template.id, label: `${template.name} (v${template.version})`,
              }))} />
              <div className="form-grid">
                <Input name="period start" label="Period start" type="date" />
                <Input name="period end" label="Period end" type="date" />
                <Input name="due date" label="Submission deadline" type="date" />
              </div>
              <fieldset className="field"><legend>Participants</legend>
                <div className="form-grid" style={{ maxHeight: "12rem", overflow: "auto" }}>
                  {employees.map((person) => <label key={person.id}><input name="participants" type="checkbox" value={person.id} /> {staffName(person)}</label>)}
                </div>
              </fieldset>
              <label><input name="allow self only" type="checkbox" /> Allow self-evaluations for employees without a reporting manager</label>
            </div>
            <div className="form-actions"><Button>Create cycle draft</Button></div>
          </form>}
      </Panel>
    </div>
    <Panel title="Review cycles">
      {!cycles.length ? <Empty>No cycles have been set up.</Empty> : <ul className="activity-list">{cycles.map((cycle) => (
        <li key={cycle.id}>
          <div><strong>{cycle.name}</strong> <TalentStatus value={cycle.state} />
            <small className="cell-meta">{cycle.template.name} v{cycle.template.version} · Due {employeeDate(cycle.dueDate)} · {cycle._count.reviews} reviews</small>
            {cycle.periodStart && cycle.periodEnd && <small className="cell-meta">{employeeDate(cycle.periodStart)} – {employeeDate(cycle.periodEnd)}</small>}
          </div>
          {cycle.state !== "CLOSED" && <form action={changeReviewCycle.bind(null, slug, "PERFORMANCE", cycle.id)}>
            <input type="hidden" name="cycle action" value={cycle.state === "DRAFT" ? "OPEN" : "CLOSE"} />
            <Button secondary>{cycle.state === "DRAFT" ? "Open cycle" : "Close cycle"}</Button>
          </form>}
        </li>
      ))}</ul>}
    </Panel>
  </>;
}
