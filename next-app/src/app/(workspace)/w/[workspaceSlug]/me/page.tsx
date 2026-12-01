import { notFound, redirect } from "next/navigation";
import { ownProfileEmployeeId } from "@/lib/access";
import { requireWorkspace } from "@/lib/auth";

export default async function MyProfile({ params }: { params: Promise<{ workspaceSlug: string }> }) {
  const { workspaceSlug } = await params;
  const workspace = await requireWorkspace(workspaceSlug);
  const employeeId = ownProfileEmployeeId(workspace);
  if (!employeeId) notFound();
  redirect(`/w/${workspace.tenant.slug}/people/${employeeId}`);
}
