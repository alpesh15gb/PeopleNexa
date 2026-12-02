import Link from "next/link";
import { redirect } from "next/navigation";
import { ownProfileEmployeeId } from "@/lib/access";
import { requireWorkspace } from "@/lib/auth";

export default async function MyProfile({ params }: { params: Promise<{ workspaceSlug: string }> }) {
  const { workspaceSlug } = await params;
  const workspace = await requireWorkspace(workspaceSlug);
  const employeeId = ownProfileEmployeeId(workspace);
  if (!employeeId) return <section className="card empty-state">
    <h1>My profile</h1>
    <p>Ask your workspace administrator to check the employee record and access linked to your account.</p>
    <Link className="button button-primary" href={`/w/${workspace.tenant.slug}/home`}>Back to my workspace</Link>
  </section>;
  redirect(`/w/${workspace.tenant.slug}/people/${employeeId}`);
}
