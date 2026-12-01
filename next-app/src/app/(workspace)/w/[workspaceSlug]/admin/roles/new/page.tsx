import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { hasTenantGrant } from "@/lib/access";
import { requireWorkspace } from "@/lib/auth";
import { db } from "@/lib/db";
import { RoleEditor } from "../role-editor";
import { delegableCapabilities } from "../role-policy";

export const metadata: Metadata = { title: "Create custom role" };

export default async function NewRolePage({ params }: { params: Promise<{ workspaceSlug: string }> }) {
  const { workspaceSlug } = await params;
  const workspace = await requireWorkspace(workspaceSlug);
  if (!hasTenantGrant(workspace, "role", "manage")) notFound();
  const capabilities = await delegableCapabilities(db, workspace.tenant.id, workspace.membership.role.grants);
  return <RoleEditor workspaceSlug={workspaceSlug} capabilities={capabilities} />;
}
