import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { canManage, getModule } from "@/modules/workforce/common";
import { WorkforceForm } from "@/modules/workforce/form";
import { createProject } from "@/modules/workforce/time-actions";
import { Empty, Field, Panel, WorkforceHeader } from "@/modules/workforce/view";

export default async function ProjectsPage({ params }: { params: Promise<{ workspaceSlug: string }> }) {
  const { workspaceSlug: slug } = await params;
  const context = await getModule(slug, "time");
  if (!canManage(context, "time")) notFound();
  const projects = await db.workProject.findMany({ where: { tenantId: context.tenant.id }, orderBy: { name: "asc" } });
  return <div className="page-stack">
    <WorkforceHeader area="Time Tracking" title="Projects" description="Manage projects available for employee time entries."
      links={[{ label: "Timesheets", href: `/w/${slug}/time` }]} />
    <Panel title="Add a project">
      <WorkforceForm action={createProject.bind(null, slug)} submit="Add project">
        <Field label="Name"><input name="name" maxLength={120} required /></Field>
      </WorkforceForm>
      {projects.length ? <ul className="activity-list">{projects.map((project) => <li key={project.id}><strong>{project.name}</strong><small>{project.active ? "Active" : "Inactive"}</small></li>)}</ul> :
        <Empty>No projects configured.</Empty>}
    </Panel>
  </div>;
}
