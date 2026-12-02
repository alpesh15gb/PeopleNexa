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
  const projects = await db.workProject.findMany({ where: { tenantId: context.tenant.id }, orderBy: [{ active: "desc" }, { name: "asc" }] });
  return <div className="page-stack">
    <WorkforceHeader area="Timesheets" title="Project setup" description="Employees can select active projects when they log time. Archived projects still appear on earlier entries."
      links={[{ label: "Timesheets", href: `/w/${slug}/time` }]} />
    <section className="card" aria-labelledby="projects-heading">
      <div className="section-heading"><h2 id="projects-heading">Projects</h2></div>
      {projects.length ? <div className="table-wrap"><table className="data-table">
        <thead><tr><th scope="col">Name</th><th scope="col">Status</th><th scope="col">Action</th></tr></thead>
        <tbody>{projects.map((project) => <tr key={project.id}>
          <th scope="row">{project.name}</th>
          <td><span className={`badge ${project.active ? "badge-active" : "badge-inactive"}`}>{project.active ? "Active" : "Archived"}</span></td>
          <td><WorkforceForm key={String(project.active)} compact action={setProjectActive.bind(null, slug, project.id, !project.active)}
            submit={project.active ? "Archive" : "Restore"} /></td>
        </tr>)}</tbody>
      </table></div> : <Empty>Add a project to include it in employee time entries.</Empty>}
    </section>
    <Panel title="Add a project">
      <WorkforceForm action={createProject.bind(null, slug)} submit="Add project">
        <Field label="Name"><input name="name" maxLength={120} required /></Field>
      </WorkforceForm>
    </Panel>
  </div>;
}
