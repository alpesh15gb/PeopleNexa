import { redirect } from "next/navigation";
import { requireWorkspace } from "@/lib/auth";

export default async function WorkspaceIndex({ params }: { params: Promise<{ workspaceSlug: string }> }) {
  const { workspaceSlug } = await params;
  const workspace = await requireWorkspace(workspaceSlug);
  redirect(`/w/${workspace.tenant.slug}/home`);
}
