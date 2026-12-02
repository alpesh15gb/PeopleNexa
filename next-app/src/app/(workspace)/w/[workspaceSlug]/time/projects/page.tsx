import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { canManage, getModule } from "@/modules/workforce/common";
import { WorkforceForm } from "@/modules/workforce/form";
import { createProject, setProjectActive } from "@/modules/workforce/time-actions";
import { Empty, Field, Panel, WorkforceHeader } from "@/modules/workforce/view";

export default async function ProjectsPage({ params }: { params: Promise<{ workspaceSlug: string }> }) {
  const { workspaceSlug: slug } = await params;
  const context = await getModule(slug, "time");
  if (!canManage(context, "time")) notFound();
  const projects = await db.workProject.findMany({
    where: { tenantId: context.tenant.id }, orderBy: [{ active: "desc" }, { name: "asc" }],
    include: { _count: { select: { entries: true } } },
  });
  return <div className="page-stack">
    <WorkforceHeader area="Time Tracking" title="Projects" description="Employees pick one of these projects when they record their hours. Hide a project when work on it ends."
      links={[{ label: "Timesheets", href: `/w/${slug}/time` }]} />
    <Panel title="Add a project">
      <WorkforceForm action={createProject.bind(null, slug)} submit="Add project">
        <Field label="Project name"><input name="name" maxLength={120} placeholder="e.g. Website redesign" required /></Field>
      </WorkforceForm>
    </Panel>
    <Panel title="Projects">
      {projects.length ? <ul className="activity-list">{projects.map((project) => <li key={project.id}>
        <span><strong>{project.name}</strong><small className="cell-meta">{project.active ? "Shown to employees" : "Hidden"} · used in {project._count.entries} entr{project._count.entries === 1 ? "y" : "ies"}</small></span>
        <WorkforceForm action={setProjectActive.bind(null, slug, project.id, !project.active)} submit={project.active ? "Hide" : "Show again"} compact />
      </li>)}</ul> : <Empty>No projects yet. Employees can still record General work.</Empty>}
    </Panel>
  </div>;
}
