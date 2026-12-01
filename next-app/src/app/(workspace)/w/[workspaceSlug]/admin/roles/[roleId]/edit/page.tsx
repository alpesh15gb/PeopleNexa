import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { hasTenantGrant } from "@/lib/access";
import { requireWorkspace } from "@/lib/auth";
import { db } from "@/lib/db";
import { uuidPattern } from "@/modules/identity/validation";
import { RoleEditor } from "../../role-editor";
import { delegableCapabilities, isCustomRole, scopeCovers } from "../../role-policy";

export const metadata: Metadata = { title: "Edit custom role" };

export default async function EditRolePage({ params }: { params: Promise<{ workspaceSlug: string; roleId: string }> }) {
  const { workspaceSlug, roleId } = await params;
  const workspace = await requireWorkspace(workspaceSlug);
  if (!hasTenantGrant(workspace, "role", "manage") || !uuidPattern.test(roleId)) notFound();

  const actorGrants = workspace.membership.role.grants;
  const role = await db.role.findFirst({
    where: { tenantId: workspace.tenant.id, id: roleId },
    select: { id: true, key: true, name: true, description: true, grants: { select: { resource: true, action: true, scope: true } } },
  });
  if (!role || !isCustomRole(role.key) || !role.grants.every((grant) => scopeCovers(actorGrants, grant))) notFound();
  const capabilities = await delegableCapabilities(db, workspace.tenant.id, actorGrants);
  return <RoleEditor workspaceSlug={workspaceSlug} capabilities={capabilities} role={role} />;
}
