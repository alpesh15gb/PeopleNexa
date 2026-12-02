import "server-only";

import { legacyLocationManagerRoleKey, scopeCovers, workspaceAccessWhere, type ScopedGrant, type WorkspaceContext } from "@/lib/access";
import { db } from "@/lib/db";
import { deliverIdentityNotice, identityDeliveryMode, identityLink } from "./delivery";
import { encodePassword, hasCurrentManageGrant, isPrismaError, issueToken, serializable, tokenDigest } from "./security";
import { normalizeEmail, type IdentityFormState } from "./validation";

const invalidInvite = "This invitation is no longer valid. Ask your administrator for a new link.";
const signInFirst = "Sign in with the invited email to continue.";
const accessMembership = { where: workspaceAccessWhere, select: { id: true }, take: 1 } as const;

type InvitationIdentity = { userId: string; verifiedHash?: string } | { newPassword: string };

export function canInviteRole(actorGrants: readonly ScopedGrant[], role: { key: string; grants: readonly ScopedGrant[] }) {
  if (role.key === "ADMIN" || role.key === legacyLocationManagerRoleKey) return false;
  if (role.key === "EMPLOYEE") return true;
  return actorGrants.some(({ resource, action, scope }) => resource === "role" && action === "manage" && scope === "ALL")
    && role.grants.every((grant) => scopeCovers(actorGrants, grant));
}

export async function sendEmployeeInvitation(context: WorkspaceContext, employeeId: string, roleId: string): Promise<IdentityFormState> {
  if (identityDeliveryMode() === "unavailable") return { error: "Configure email delivery before sending invitations." };

  const { token, tokenHash } = issueToken();
  const link = identityLink("/invite", token);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + 7 * 24 * 60 * 60_000);
  const { tenant, user } = context;

  try {
    const result = await serializable(async (tx) => {
      const actor = await tx.membership.findFirst({
        where: {
          id: context.membership.id, tenantId: tenant.id, userId: user.id,
          role: { grants: { some: { resource: "invitations", action: "manage", scope: "ALL" } } },
          ...workspaceAccessWhere,
        },
        select: { role: { select: { grants: { select: { resource: true, action: true, scope: true } } } } },
      });
      if (!actor) return { error: "Invitation permissions changed." };
      const [employee, role] = await Promise.all([
        tx.employee.findFirst({
          where: { id: employeeId, tenantId: tenant.id, status: { not: "INACTIVE" }, membership: null },
          select: { id: true, workEmail: true, firstName: true, lastName: true },
        }),
        tx.role.findFirst({
          where: { id: roleId, tenantId: tenant.id },
          select: { key: true, grants: { select: { resource: true, action: true, scope: true } } },
        }),
      ]);
      if (!employee || !role) return { error: "Choose an available employee and role." };
      if (!canInviteRole(actor.role.grants, role)) {
        return { error: "You cannot invite an employee into this role." };
      }
      const email = normalizeEmail(employee.workEmail ?? "");
      if (!email) return { error: "Add a valid work email to the employee record first." };
      const memberWithEmail = await tx.membership.findFirst({
        where: { tenantId: tenant.id, user: { email } },
        select: { id: true },
      });
      if (memberWithEmail) return { error: "This email already has a workspace account. Review the account in Workspace roles before sending another invitation." };

      const existing = await tx.employeeInvitation.findUnique({
        where: { tenantId_employeeId: { tenantId: tenant.id, employeeId } },
        select: { updatedAt: true, acceptedAt: true, revokedAt: true, expiresAt: true },
      });
      if (existing?.acceptedAt) return { error: "This employee already accepted a workspace invitation." };
      if (existing && !existing.revokedAt && existing.expiresAt > now && now.getTime() - existing.updatedAt.getTime() < 40_000) {
        return { error: "A link was issued just now. Wait a moment before sending a replacement." };
      }

      const data = {
        roleId, email, tokenHash, createdById: user.id, expiresAt, acceptedAt: null, revokedAt: null,
        deliveryStatus: "SENDING" as const,
      };
      const invitation = await tx.employeeInvitation.upsert({
        where: { tenantId_employeeId: { tenantId: tenant.id, employeeId } },
        create: { tenantId: tenant.id, employeeId, ...data },
        update: data,
        select: { id: true },
      });
      const name = `${employee.firstName} ${employee.lastName}`;
      await tx.auditEvent.create({
        data: {
          tenantId: tenant.id, actorId: user.id, action: existing ? "invitation.reissued" : "invitation.issued",
          entityType: "employee-invitation", entityId: invitation.id, summary: `Issued a workspace invitation for ${name}.`,
        },
      });
      return { email, name, invitationId: invitation.id };
    });
    if (result.error || !result.email) return { error: result.error ?? "Unable to create an invitation." };

    const record = { id: result.invitationId, tenantId: tenant.id, tokenHash };
    let delivered: Awaited<ReturnType<typeof deliverIdentityNotice>>;
    try {
      delivered = await deliverIdentityNotice({
        to: result.email,
        subject: `Your invitation to ${tenant.name}`,
        text: `Hello ${result.name},\n\nOpen the link to join ${tenant.name} in People Nexa. The link is valid for seven days and can only be used once.\n\n${link}`,
      });
    } catch {
      await db.employeeInvitation.updateMany({ where: record, data: { deliveryStatus: "FAILED" } });
      return { error: "Email delivery failed. Check the mail settings, then send a replacement link." };
    }
    await db.employeeInvitation.updateMany({ where: record, data: { deliveryStatus: delivered } });
    return { message: delivered === "LOCAL_SAVED"
      ? `Invitation for ${result.name} saved to the local test mailbox.`
      : `Invitation for ${result.name} handed to the mail service.` };
  } catch (error) {
    if (isPrismaError(error, "P2002") || isPrismaError(error, "P2034")) {
      return { error: "The invitation changed. Refresh the page and try again." };
    }
    throw error;
  }
}

export async function revokeEmployeeInvitation(context: WorkspaceContext, id: string): Promise<IdentityFormState & { employeeId?: string }> {
  const { tenant, user } = context;
  return serializable(async (tx) => {
    if (!await hasCurrentManageGrant(tx, context, "invitations")) return { error: "Invitation permissions changed." };
    const [revoked] = await tx.employeeInvitation.updateManyAndReturn({
      where: { id, tenantId: tenant.id, acceptedAt: null, revokedAt: null, expiresAt: { gt: new Date() } },
      data: { revokedAt: new Date() },
      select: { employeeId: true },
    });
    if (!revoked) return { error: "This invitation is already closed." };
    await tx.auditEvent.create({
      data: { tenantId: tenant.id, actorId: user.id, action: "invitation.revoked", entityType: "employee-invitation", entityId: id, summary: "Revoked an employee invitation." },
    });
    return { message: "Invitation revoked.", employeeId: revoked.employeeId };
  });
}

export async function invitationPreview(token: unknown) {
  const tokenHash = tokenDigest(token);
  if (!tokenHash) return null;
  const invitation = await db.employeeInvitation.findFirst({
    where: {
      tokenHash,
      acceptedAt: null,
      revokedAt: null,
      expiresAt: { gt: new Date() },
      role: { key: { notIn: ["ADMIN", legacyLocationManagerRoleKey] } },
      employee: { status: { not: "INACTIVE" }, membership: null },
    },
    select: {
      email: true,
      role: { select: { key: true, name: true } },
      employee: { select: { firstName: true, workEmail: true, tenant: { select: { name: true, slug: true } } } },
    },
  });
  if (!invitation || normalizeEmail(invitation.employee.workEmail ?? "") !== invitation.email) return null;
  const existing = await db.user.findUnique({
    where: { email: invitation.email },
    select: { id: true, legacyLoginDisabled: true, mustChangePassword: true, memberships: accessMembership },
  });
  const canSignIn = Boolean(existing?.memberships.length) && !existing?.legacyLoginDisabled;
  return {
    ...invitation,
    existingUserId: existing?.id,
    canSignIn,
    signInBlocked: Boolean(existing?.legacyLoginDisabled || (existing?.mustChangePassword && !canSignIn)),
  };
}

export async function acceptEmployeeInvitation(
  token: unknown,
  identity: InvitationIdentity,
): Promise<IdentityFormState> {
  const tokenHash = tokenDigest(token);
  if (!tokenHash) return { error: invalidInvite };
  const passwordHash = "newPassword" in identity ? await encodePassword(identity.newPassword) : null;

  try {
    return await serializable(async (tx) => {
      const now = new Date();
      const invitation = await tx.employeeInvitation.findFirst({
        where: {
          tokenHash, acceptedAt: null, revokedAt: null, expiresAt: { gt: now },
          role: { key: { notIn: ["ADMIN", legacyLocationManagerRoleKey] } },
        },
        select: {
          id: true, tenantId: true, employeeId: true, roleId: true, email: true,
          employee: { select: { firstName: true, lastName: true, workEmail: true, status: true, membership: { select: { id: true } } } },
        },
      });
      if (!invitation || invitation.employee.membership || invitation.employee.status === "INACTIVE"
          || normalizeEmail(invitation.employee.workEmail ?? "") !== invitation.email) return { error: invalidInvite };

      const existing = await tx.user.findUnique({
        where: { email: invitation.email },
        select: { id: true, passwordHash: true, mustChangePassword: true, legacyLoginDisabled: true, memberships: accessMembership },
      });
      if (existing?.legacyLoginDisabled || existing?.mustChangePassword) return { error: signInFirst };
      if (existing && (!("userId" in identity) || existing.id !== identity.userId)) return { error: signInFirst };
      if (existing && "userId" in identity && identity.verifiedHash !== undefined) {
        if (existing.memberships.length) return { error: signInFirst };
        if (existing.passwordHash !== identity.verifiedHash) return { error: "Your password changed. Enter your current password again." };
      }
      if (!existing && !passwordHash) return { error: "Choose a password to set up your account." };
      if (existing && await tx.membership.findUnique({
        where: { tenantId_userId: { tenantId: invitation.tenantId, userId: existing.id } },
        select: { id: true },
      })) return { error: "This account already has access to the workspace. Contact your administrator to link the employee record." };

      const claim = await tx.employeeInvitation.updateMany({
        where: { id: invitation.id, tokenHash, acceptedAt: null, revokedAt: null, expiresAt: { gt: now } },
        data: { acceptedAt: now },
      });
      if (claim.count !== 1) return { error: invalidInvite };

      const name = `${invitation.employee.firstName} ${invitation.employee.lastName}`;
      const person = existing ?? await tx.user.create({
        data: { email: invitation.email, name, passwordHash: passwordHash! },
        select: { id: true },
      });
      await tx.membership.create({
        data: { tenantId: invitation.tenantId, userId: person.id, employeeId: invitation.employeeId, roleId: invitation.roleId },
      });
      await tx.auditEvent.create({
        data: {
          tenantId: invitation.tenantId, actorId: person.id, action: "invitation.accepted",
          entityType: "employee-invitation", entityId: invitation.id, summary: `${name} accepted an employee invitation.`,
        },
      });
      return { message: "Your workspace access is ready. You can sign in now." };
    });
  } catch (error) {
    if (isPrismaError(error, "P2002") || isPrismaError(error, "P2034")) return { error: "This invitation changed. Reopen the link and try again." };
    throw error;
  }
}
