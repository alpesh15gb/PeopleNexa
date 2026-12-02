import { ModuleCard, ModuleFeedback, ModuleHeader, ModuleStatus, type ModuleQuery } from "@/components/module-ui";
import { hasTenantGrant } from "@/lib/access";
import { db } from "@/lib/db";
import { changeSurveyState, createSurvey, submitSurvey } from "@/modules/services/survey-actions";
import { servicePage } from "@/modules/services/shared";

export const metadata = { title: "Surveys" };

export default async function Surveys({ params, searchParams }: { params: Promise<{ workspaceSlug: string }>; searchParams: ModuleQuery }) {
  const { workspaceSlug } = await params;
  const workspace = await servicePage(workspaceSlug, "surveys");
  const tenantId = workspace.tenant.id;
  const manage = hasTenantGrant(workspace, "surveys", "manage");
  const campaigns = await db.surveyCampaign.findMany({
    where: { tenantId, ...(manage ? {} : { state: "LIVE" }) },
    include: { version: true, participation: { where: { membershipId: workspace.membership.id }, select: { membershipId: true } } },
    orderBy: { createdAt: "desc" },
    take: 40,
  });
  const eligible = campaigns.flatMap((campaign) => campaign.version && campaign.state === "CLOSED" ? [campaign.version.id] : []);
  const counts = manage && eligible.length ? await db.surveyResponse.groupBy({ where: { tenantId, versionId: { in: eligible } }, by: ["versionId"], _count: { _all: true } }) : [];
  const visibleResults = new Set(counts.filter((count) => count._count._all >= 3).map((count) => count.versionId));
  const responses = visibleResults.size ? await db.surveyResponse.findMany({ where: { tenantId, versionId: { in: [...visibleResults] } }, select: { versionId: true, scores: true } }) : [];
  return <div className="page-stack">
    <ModuleHeader title="Surveys" description={manage ? "Publish staff questionnaires and review aggregate feedback." : "Answer open surveys from your company. You can see results once a survey closes."} />
    <ModuleFeedback query={searchParams} />
    {manage && <ModuleCard title="New survey">
      <form action={createSurvey.bind(null, workspaceSlug)}>
        <div className="form-grid">
          <label className="field">Survey title<input name="title" required maxLength={100} placeholder="e.g. December team check-in" /></label>
          <label className="field">Statements to rate, one per line
            <textarea name="questions" required maxLength={1800} rows={4} placeholder={"I feel valued at work" + String.fromCharCode(10) + "I have the tools I need to do my job"} />
            <small>People answer each line on a 1–5 scale (Very low to Very high), so write statements they can agree with, not open questions.</small></label>
        </div>
        <div className="form-actions"><label><input type="checkbox" name="anonymous" defaultChecked /> Anonymous responses</label><button className="button button-primary">Save draft</button></div>
      </form>
    </ModuleCard>}
    {campaigns.map((campaign) => {
      const answers = responses.filter((answer) => answer.versionId === campaign.version?.id);
      const submitted = campaign.participation.length > 0;
      return <ModuleCard key={campaign.id} title={campaign.title}>
        <div className="module-inline"><ModuleStatus state={campaign.state} /><span>{campaign.anonymous ? "Anonymous" : "Named"} · {(campaign.version?.prompts ?? campaign.draftPrompts).length} questions</span></div>
        {manage && campaign.state !== "CLOSED" && <form action={changeSurveyState.bind(null, workspaceSlug)} className="form-actions">
          <input type="hidden" name="id" value={campaign.id} />
          <button className="button button-secondary" name="command" value={campaign.state === "DRAFT" ? "publish" : "close"}>{campaign.state === "DRAFT" ? "Publish to workspace" : "Close survey"}</button>
        </form>}
        {campaign.state === "LIVE" && (submitted ? <p className="muted">Response submitted.</p> : <form action={submitSurvey.bind(null, workspaceSlug)} className="module-form">
          <input type="hidden" name="id" value={campaign.id} />
          {campaign.version?.prompts.map((prompt, index) => <label className="field" key={index}>{prompt}<select name={`score-${index}`} required>
            <option value="">Choose a rating</option><option value="1">1 · Very low</option><option value="2">2 · Low</option><option value="3">3 · Neutral</option><option value="4">4 · High</option><option value="5">5 · Very high</option>
          </select></label>)}
          <div><button className="button button-primary">Submit response</button></div>
        </form>)}
        {campaign.state === "CLOSED" && manage && (answers.length >= 3 ? <dl className="details-grid">
          {campaign.version?.prompts.map((prompt, index) => <div key={index}><dt>{prompt}</dt><dd>{(answers.reduce((total, answer) => total + answer.scores[index], 0) / answers.length).toFixed(1)} / 5</dd></div>)}
        </dl> : <p className="muted">Results are available after at least three responses.</p>)}
      </ModuleCard>;
    })}
    {!campaigns.length && <p className="card empty-state">There are no surveys to display.</p>}
  </div>;
}
