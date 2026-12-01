"use server";

import { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { hasTenantGrant, legacyLocationManagerRoleKey, workspaceAccessWhere } from "@/lib/access";
import { requireWorkspace } from "@/lib/auth";
import { db } from "@/lib/db";
import { scopeCovers } from "./role-policy";

export type RoleAssignmentState = {
  error?: string;
  message?: string;
};

const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const maxRetries = 3;

const manageRoles = { resource: "role", action: "manage", scope: "ALL" } as const;

export async function changeMemberRole(
  _previous: RoleAssignmentState,
  formData: FormData,
): Promise<RoleAssignmentState> {
  const workspaceSlug = formData.get("workspaceSlug");
  if (typeof workspaceSlug !== "string" || !workspaceSlug || workspaceSlug.length > 100) {
    return { error: "Choose a workspace and try again." };
  }
  const workspace = await requireWorkspace(workspaceSlug);
  if (!hasTenantGrant(workspace, "role", "manage")) {
    return { error: "Workspace roles require administrator access." };
  }

  const membershipId = formData.get("membershipId");
  const roleId = formData.get("roleId");
  const expectedRoleId = formData.get("expectedRoleId");
  if (typeof membershipId !== "string" || !uuid.test(membershipId)
      || typeof roleId !== "string" || !uuid.test(roleId)
      || typeof expectedRoleId !== "string" || !uuid.test(expectedRoleId)) {
    return { error: "Choose a role and try again." };
  }
  const { tenant, user } = workspace;

  for (let attempt = 0; attempt < maxRetries; attempt += 1) {
    try {
      const result = await db.$transaction(async (tx) => {
        const actor = await tx.membership.findFirst({
          where: { tenantId: tenant.id, userId: user.id, role: { grants: { some: manageRoles } }, ...workspaceAccessWhere },
          select: {
            id: true,
            role: { select: { grants: { select: { resource: true, action: true, scope: true } } } },
          },
        });
        if (!actor) return { error: "Your permission to manage workspace roles has changed." };

        const member = await tx.membership.findFirst({
          where: { tenantId: tenant.id, id: membershipId },
          select: {
            roleId: true,
            role: { select: { key: true, name: true } },
            employee: { select: { status: true } },
            user: { select: { name: true } },
          },
        });
        const nextRole = await tx.role.findFirst({
          where: { tenantId: tenant.id, id: roleId },
          select: {
            key: true,
            name: true,
            grants: { select: { resource: true, action: true, scope: true } },
          },
        });
        if (!member || !nextRole) return { error: "This member or role is unavailable." };
        if (member.roleId !== expectedRoleId) {
          return { error: "This member’s role changed. Refresh the page and try again." };
        }
        if (member.roleId === roleId) return { message: "The selected role is already assigned." };
        if (nextRole.key === legacyLocationManagerRoleKey) {
          return { error: "This role belongs to imported location manager assignments." };
        }
        if (!nextRole.grants.every((grant) => scopeCovers(actor.role.grants, grant))) {
          return { error: "This role has permissions outside your authority." };
        }

        if (member.role.key === "ADMIN" && member.employee?.status !== "INACTIVE" && nextRole.key !== "ADMIN") {
          const anotherAdmin = await tx.membership.findFirst({
            where: { id: { not: membershipId }, tenantId: tenant.id, role: { key: "ADMIN" }, ...workspaceAccessWhere },
            select: { id: true },
          });
          if (!anotherAdmin) return { error: "Keep at least one active workspace administrator." };
        }

        const update = await tx.membership.updateMany({
          where: { tenantId: tenant.id, id: membershipId, roleId: expectedRoleId },
          data: { roleId },
        });
        if (update.count !== 1) {
          return { error: "This member’s role changed. Refresh the page and try again." };
        }

        await tx.auditEvent.create({
          data: {
            tenantId: tenant.id,
            actorId: user.id,
            action: "role.changed",
            entityType: "membership",
            entityId: membershipId,
            summary: `Changed ${member.user.name} from ${member.role.name} to ${nextRole.name}.`,
          },
        });
        return {
          changed: true,
          leaveRolePage: actor.id === membershipId && !nextRole.grants.some((grant) => grant.resource === manageRoles.resource
            && grant.action === manageRoles.action && grant.scope === manageRoles.scope),
          message: "Role updated.",
        };
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });

      if (result.changed) {
        const base = `/w/${encodeURIComponent(tenant.slug)}`;
        revalidatePath(`${base}/admin/roles`);
        revalidatePath(`${base}/people/hierarchy`);
        revalidatePath(`${base}/admin/audit`);
        if (result.leaveRolePage) redirect(`${base}/home`);
      }
      return { error: result.error, message: result.message };
    } catch (error) {
      if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== "P2034") {
        throw error;
      }
    }
  }

  return { error: "Another role change is in progress. Try again." };
}
