import type { Prisma, TalentReviewEvaluator, TalentReviewKind } from "@prisma/client";
import { can } from "@/lib/access";
import { db } from "@/lib/db";
import { moduleEmployeeWhere } from "@/lib/module-access";
import { employeeDate } from "@/lib/presentation";
import { canReviewSelf, reviewManagerScope, reviewResource } from "./review-access";
import { changeReviewCycle, createReviewCycle, saveReviewResponse, saveReviewTemplate } from "./review-actions";
import { readLines, talentContext } from "./server";
import { Button, Empty, Input, Panel, Select, TalentNotice, TalentPage, TalentStatus, Textbox, staffName, type TalentSearch } from "./ui";

function answerAt(answers: Prisma.JsonValue | undefined, index: number) {
  const result = Array.isArray(answers) ? answers[index] : undefined;
  if (!result || typeof result !== "object" || Array.isArray(result)) return { score: "", comment: "" };
  return {
    score: typeof result.score === "number" ? result.score : "",
    comment: typeof result.comment === "string" ? result.comment : "",
  };
}

export async function ReviewWorkspace({ slug, kind, searchParams }: { slug: string; kind: TalentReviewKind; searchParams: TalentSearch }) {
  const resource = reviewResource(kind);
  const { workspace, tenantId, manager } = await talentContext(slug, resource);
  const memberId = workspace.membership.employeeId;
  const hasSelfReview = canReviewSelf(workspace.membership.role.grants, resource);
  const [visibleSubjects, templates, cycles, staff] = await Promise.all([
    !manager && memberId ? db.employee.findMany({
      where: { AND: [{ id: { not: memberId } }, moduleEmployeeWhere(workspace, resource)] }, select: { id: true },
    }) : [],
    manager ? db.talentReviewTemplate.findMany({ where: { tenantId, kind }, orderBy: [{ name: "asc" }, { version: "desc" }], take: 100 }) : [],
    manager ? db.talentReviewCycle.findMany({
      where: { tenantId, kind }, orderBy: [{ dueDate: "desc" }, { id: "asc" }], take: 100,
      include: { _count: { select: { reviews: true } }, template: { select: { name: true, version: true } } },
    }) : [],
    manager ? db.employee.findMany({ where: { tenantId, status: "ACTIVE" }, orderBy: [{ lastName: "asc" }, { firstName: "asc" }], select: { id: true, firstName: true, lastName: true } }) : [],
  ]);
  const reviews = await db.talentReview.findMany({
    where: {
      tenantId,
      cycle: { kind, ...(manager ? {} : { state: { not: "DRAFT" } }) },
      ...(manager ? {} : { OR: [
        ...(memberId && hasSelfReview ? [{ employeeId: memberId }] : []),
        ...(memberId && visibleSubjects.length ? [{ managerId: memberId, employeeId: { in: visibleSubjects.map(({ id }) => id) } }] : []),
      ] }),
    },
    orderBy: [{ cycle: { dueDate: "asc" } }, { id: "asc" }], take: 100,
    select: { id: true, completedAt: true, employeeId: true, managerId: true, questions: true,
      cycle: { select: { id: true, name: true, dueDate: true, state: true } },
      responses: { select: { employeeId: true, evaluator: true, submittedAt: true, updatedAt: true } },
    },
  });
  const reviewIds = reviews.map((review) => review.id);
  const names = new Map(staff.map((person) => [person.id, staffName(person)]));
  const missingIds = [...new Set(reviews.map((review) => review.employeeId).filter((id) => !names.has(id)))];
  const assignedSubjects = memberId ? reviews.filter((review) => review.managerId === memberId && review.employeeId !== memberId).map((review) => review.employeeId) : [];
  const [approvedSubjects, missingPeople] = await Promise.all([
    assignedSubjects.length && can(workspace, resource, "approve") ? db.employee.findMany({
      where: { id: { in: [...new Set(assignedSubjects)] }, ...reviewManagerScope(workspace, resource) }, select: { id: true },
    }) : [],
    missingIds.length > 0 ? db.employee.findMany({ where: { tenantId, id: { in: missingIds } }, select: { id: true, firstName: true, lastName: true } }) : [],
  ]);
  const approved = new Set(approvedSubjects.map(({ id }) => id));
  const evaluators = new Map<string, TalentReviewEvaluator>();
  for (const review of reviews) {
    if (hasSelfReview && review.employeeId === memberId) evaluators.set(review.id, "EMPLOYEE");
    else if (review.managerId === memberId && approved.has(review.employeeId)) evaluators.set(review.id, "MANAGER");
  }
  const answers = reviewIds.length ? await db.talentReviewResponse.findMany({
    where: { tenantId, reviewId: { in: reviewIds }, OR: [
      ...(memberId && evaluators.size ? [{ employeeId: memberId, reviewId: { in: [...evaluators.keys()] } }] : []),
      { review: { completedAt: { not: null } }, submittedAt: { not: null } },
    ] },
    select: { reviewId: true, evaluator: true, answers: true },
  }) : [];
  for (const person of missingPeople) names.set(person.id, staffName(person));
  const payload = new Map(answers.map((item) => [`${item.reviewId}:${item.evaluator}`, item.answers]));
  const hasCareer = can(workspace, "career", "read");
  const title = kind === "PULSE" ? "Performance Pulse" : "Performance reviews";

  return (
    <TalentPage title={title} description={kind === "PULSE" ? (manager ? "Run short, frequent check-ins. Each has an employee self-review and a manager review." : "Short, frequent check-ins. Complete your self-review when one is assigned to you.") : (manager ? "Schedule formal review cycles and capture employee and manager evaluations." : "Formal performance reviews. Complete your self-review when a cycle opens for you.")} links={hasCareer ? [{ href: `/w/${slug}/career`, label: "Development plans" }] : undefined}>
      <TalentNotice search={searchParams} />
      {manager && <div className="form-grid">
        <Panel title="Save a review template"><form action={saveReviewTemplate.bind(null, slug, kind)}>
          <div className="page-stack"><Input name="template name" label="Template name" /><Textbox name="questions" label="Review questions, one per line" /></div>
          <div className="form-actions"><Button>Save template</Button></div>
        </form></Panel>
        <Panel title={kind === "PULSE" ? "Plan a pulse check-in" : "Create a review cycle"}>
          {!templates.length || !staff.length ? <Empty>Save a template and add active employees to create a cycle.</Empty> : <form action={createReviewCycle.bind(null, slug, kind)}>
            <div className="page-stack">
              <Input name="cycle name" label="Cycle name" />
              <Select name="template" label="Review template" values={templates.map((template) => ({ value: template.id, label: `${template.name} (v${template.version})` }))} />
              <Input name="due date" label="Due date" type="date" />
              <fieldset className="field"><legend>Participants</legend>
                <div className="form-grid" style={{ maxHeight: "12rem", overflow: "auto" }}>
                  {staff.map((person) => <label key={person.id}><input type="checkbox" name="participants" value={person.id} /> {staffName(person)}</label>)}
                </div>
              </fieldset>
              <label><input type="checkbox" name="allow self only" /> Allow self-evaluations for employees without a reporting manager</label>
            </div>
            <div className="form-actions"><Button>Create cycle draft</Button></div>
          </form>}
        </Panel>
      </div>}
      {manager && <Panel title={kind === "PULSE" ? "Plans and cycles" : "Review cycles"}>
        {!cycles.length && <Empty>No cycles have been set up.</Empty>}
        <ul className="activity-list">{cycles.map((cycle) => <li key={cycle.id}>
          <div><strong>{cycle.name}</strong> <TalentStatus value={cycle.state} /><small className="cell-meta">{cycle.template.name} v{cycle.template.version} · Due {employeeDate(cycle.dueDate)} · {cycle._count.reviews} review(s)</small></div>
          {cycle.state !== "CLOSED" && <form action={changeReviewCycle.bind(null, slug, kind, cycle.id)}>
            <input type="hidden" name="cycle action" value={cycle.state === "DRAFT" ? "OPEN" : "CLOSE"} />
            <Button secondary>{cycle.state === "DRAFT" ? "Open cycle" : "Close cycle"}</Button>
          </form>}
        </li>)}</ul>
      </Panel>}
      {!reviews.length && <Panel title="Evaluations"><Empty>No evaluations are available.</Empty></Panel>}
      {reviews.map((review) => {
        const evaluator = evaluators.get(review.id);
        const own = review.responses.find((response) => response.evaluator === evaluator);
        const draft = evaluator ? payload.get(`${review.id}:${evaluator}`) : undefined;
        const questions = readLines(review.questions);
        const status = review.completedAt ? "COMPLETE" : review.cycle.state === "DRAFT" ? "DRAFT" : review.cycle.dueDate.toISOString().slice(0, 10) < new Date().toISOString().slice(0, 10) ? "OVERDUE" : "OPEN";
        return <Panel key={review.id} title={`${names.get(review.employeeId) ?? "Employee"} · ${review.cycle.name}`}>
          <div className="header-actions"><TalentStatus value={status} /><small>Due {employeeDate(review.cycle.dueDate)}</small></div>
          <div className="details-grid">
            <div>Employee evaluation<br /><TalentStatus value={review.responses.some((item) => item.evaluator === "EMPLOYEE" && item.submittedAt) ? "SUBMITTED" : "PENDING"} /></div>
            {review.managerId && <div>Manager evaluation<br /><TalentStatus value={review.responses.some((item) => item.evaluator === "MANAGER" && item.submittedAt) ? "SUBMITTED" : "PENDING"} /></div>}
          </div>
          {evaluator && review.cycle.state === "OPEN" && !own?.submittedAt && !review.completedAt && <details>
            <summary>Write evaluation</summary>
            <form action={saveReviewResponse.bind(null, slug, kind, review.id)}>
              <input type="hidden" name="previous revision" value={own?.updatedAt.toISOString() ?? ""} />
              <div className="page-stack">{questions.map((question, index) => {
                const answer = answerAt(draft, index);
                return <fieldset key={index} className="field">
                  <legend>{question}</legend>
                  <div className="form-grid">
                    <Input name={`score ${index + 1}`} label="Score (1–5)" type="number" min={1} max={5} value={answer.score} required={false} />
                    <Textbox name={`comment ${index + 1}`} label="Comment" maxLength={1500} value={answer.comment} required={false} />
                  </div>
                </fieldset>;
              })}</div>
              <div className="form-actions">
                <button className="button button-secondary" type="submit" name="response action" value="DRAFT">Save draft</button>
                <button className="button button-primary" type="submit" name="response action" value="SUBMIT">Submit evaluation</button>
              </div>
            </form>
          </details>}
          {review.completedAt && <div className="form-grid">
            {review.responses.filter((response) => response.submittedAt).map((response) => <div key={response.evaluator}>
              <h3>{response.evaluator === "EMPLOYEE" ? "Employee response" : "Manager response"}</h3>
              <ul className="activity-list">{questions.map((question, index) => {
                const answer = answerAt(payload.get(`${review.id}:${response.evaluator}`), index);
                return <li key={index}><div><strong>{question}</strong><p>{answer.comment}</p></div><span>{answer.score || "—"} / 5</span></li>;
              })}</ul>
            </div>)}
          </div>}
        </Panel>;
      })}
    </TalentPage>
  );
}
