"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { hasTenantGrant, workspaceAccessWhere } from "@/lib/access";
import { requireWorkspace } from "@/lib/auth";
import { isPrismaError, serializable } from "@/modules/identity/security";
import { readField, uuidPattern, type IdentityFormState } from "@/modules/identity/validation";
import { capabilityKey, delegableCapabilities, isCustomRole, roleFingerprint, scopeCovers } from "./role-policy";

export async function saveRolePolicy(_: IdentityFormState, data: FormData): Promise<IdentityFormState> {
  const slug = readField(data, "workspaceSlug", 100);
  const name = readField(data, "name", 80);
  const description = data.get("description");
  const roleId = readField(data, "roleId", 36);
  const expectedPolicy = readField(data, "expectedPolicy", 64);
  const submitted = data.getAll("grants");
  if (!slug || !name || typeof description !== "string" || description.trim().length > 250) {
    return { error: "Enter a role name of up to 80 characters and a description of up to 250 characters." };
  }
  if (data.has("roleId") && (!uuidPattern.test(roleId) || !/^[a-f0-9]{64}$/.test(expectedPolicy))) {
    return { error: "This role selection is unavailable." };
  }
  if (submitted.length > 250 || submitted.some((item) => typeof item !== "string" || item.length > 100)) {
    return { error: "Review the selected permissions and try again." };
  }
  const grantKeys = new Set(submitted as string[]);

  const workspace = await requireWorkspace(slug);
  if (!hasTenantGrant(workspace, "role", "manage")) return { error: "Workspace roles require administrator access." };
  const { tenant, user } = workspace;

  try {
    const result = await serializable(async (tx) => {
      const actor = await tx.membership.findFirst({
        where: {
          id: workspace.membership.id,
          tenantId: tenant.id,
          userId: user.id,
          role: { grants: { some: { resource: "role", action: "manage", scope: "ALL" } } },
          ...workspaceAccessWhere,
        },
        select: { role: { select: { grants: { select: { resource: true, action: true, scope: true } } } } },
      });
      if (!actor) return { error: "Your permission to manage roles has changed." };

      const assignable = await delegableCapabilities(tx, tenant.id, actor.role.grants);
      const selected = assignable.filter((grant) => grantKeys.has(capabilityKey(grant)));
      if (selected.length !== grantKeys.size) return { error: "One or more selected permissions are unavailable to delegate." };

      const current = roleId ? await tx.role.findFirst({
        where: { tenantId: tenant.id, id: roleId },
        select: {
          id: true, key: true, name: true, description: true,
          grants: { select: { resource: true, action: true, scope: true } },
        },
      }) : null;
      if (roleId && (!current || !isCustomRole(current.key))) return { error: "Built-in role policies cannot be changed." };
      if (current && roleFingerprint(current) !== expectedPolicy) return { error: "This role changed. Reload it before saving." };
      if (current && !current.grants.every((grant) => scopeCovers(actor.role.grants, grant))) {
        return { error: "This role has permissions outside your authority." };
      }

      const duplicate = await tx.role.findFirst({
        where: { tenantId: tenant.id, name: { equals: name, mode: "insensitive" }, ...(current ? { id: { not: current.id } } : {}) },
        select: { id: true },
      });
      if (duplicate) return { error: "A role with that name already exists." };

      const role = current
        ? await tx.role.update({ where: { tenantId_id: { tenantId: tenant.id, id: current.id } }, data: { name, description: description.trim() }, select: { id: true } })
        : await tx.role.create({ data: { tenantId: tenant.id, name, description: description.trim(), key: `CUSTOM_${randomUUID()}` }, select: { id: true } });

      const existingKeys = new Set(current?.grants.map(capabilityKey));
      if (current) {
        const remove = current.grants.filter((grant) => !grantKeys.has(capabilityKey(grant)));
        if (remove.length) await tx.roleGrant.deleteMany({ where: { tenantId: tenant.id, roleId: role.id, OR: remove } });
      }
      const add = selected.filter((grant) => !existingKeys.has(capabilityKey(grant)));
      if (add.length) await tx.roleGrant.createMany({ data: add.map((grant) => ({ ...grant, tenantId: tenant.id, roleId: role.id })) });

      await tx.auditEvent.create({
        data: {
          tenantId: tenant.id, actorId: user.id, action: current ? "role.policy-updated" : "role.created",
          entityType: "role", entityId: role.id,
          summary: current ? `Updated the custom role ${name}.` : `Created the custom role ${name}.`,
        },
      });
      return { changed: true };
    });
    if (result.error) return { error: result.error };
  } catch (error) {
    if (isPrismaError(error, "P2002") || isPrismaError(error, "P2034")) {
      return { error: "Role data changed while saving. Refresh the page and try again." };
    }
    throw error;
  }

  const base = `/w/${encodeURIComponent(tenant.slug)}`;
  revalidatePath(`${base}/admin/roles`, "layout");
  revalidatePath(`${base}/admin/audit`);
  redirect(`${base}/admin/roles`);
}
