import { notFound, redirect } from "next/navigation";
import { can } from "@/lib/access";
import { requireWorkspace } from "@/lib/auth";

export default async function MyProfile({ params }: { params: Promise<{ workspaceSlug: string }> }) {
  const { workspaceSlug } = await params;
  const workspace = await requireWorkspace(workspaceSlug);
  if (!workspace.membership.employeeId || !can(workspace, "employee", "read")) notFound();
  redirect(`/w/${workspace.tenant.slug}/people/${workspace.membership.employeeId}`);
}
