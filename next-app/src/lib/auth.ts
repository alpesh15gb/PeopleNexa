import "server-only";

import { cookies, headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { cache } from "react";

import { workspaceAccessWhere, workspaceMembershipSelect, type WorkspaceContext } from "@/lib/access";
import { db } from "@/lib/db";
import { passwordChangeHref, signInHref, workspaceRequestPathHeader, workspaceReturnPath } from "@/lib/sign-in-destination";
import { digest, encodePassword, issueToken, serializable, tokenDigest, verifyPasswordHash, type PasswordAccount } from "@/modules/identity/security";

const SESSION_COOKIE = "northstar_session";
const PASSWORD_CHANGE_COOKIE = "peoplenexa_password_change";
const SESSION_HOURS = 12;
const REMEMBER_DAYS = 30;
const PASSWORD_CHANGE_MINUTES = 15;
const userSelect = { id: true, name: true, email: true } as const;
const passwordChangeAccount = {
  mustChangePassword: true,
  legacyLoginDisabled: false,
  memberships: { some: workspaceAccessWhere },
} as const;
const cookieOptions = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax",
  path: "/",
} as const;

function passwordChangeTokenHash(token: string) {
  return digest(`password-change:${token}`);
}

function getPasswordChangeTokenHash(jar: Awaited<ReturnType<typeof cookies>>) {
  const token = jar.get(PASSWORD_CHANGE_COOKIE)?.value;
  return token && /^[a-f0-9]{64}$/.test(token) ? passwordChangeTokenHash(token) : null;
}

export const getCurrentUser = cache(async () => {
  const tokenHash = tokenDigest((await cookies()).get(SESSION_COOKIE)?.value);
  if (!tokenHash) return null;

  const session = await db.session.findFirst({
    where: {
      tokenHash,
      expiresAt: { gt: new Date() },
      user: { mustChangePassword: false, legacyLoginDisabled: false },
    },
    select: { user: { select: userSelect } },
  });
  return session?.user ?? null;
});

export const getWorkspaceChoices = cache(async (userId: string) => {
  const memberships = await db.membership.findMany({
    where: { userId, ...workspaceAccessWhere },
    orderBy: [{ tenant: { name: "asc" } }, { tenant: { slug: "asc" } }],
    select: { tenant: { select: { slug: true, name: true } }, role: { select: { name: true } } },
  });
  return memberships.map(({ tenant, role }) => ({ ...tenant, role: role.name }));
});

export async function workspaceDestination(userId: string, next?: unknown) {
  const choices = await getWorkspaceChoices(userId);
  const target = workspaceReturnPath(next);
  if (target && choices.some((workspace) => workspace.slug === target.slug)) return target.href;
  return choices.length === 1 ? `/w/${encodeURIComponent(choices[0].slug)}/home` : "/workspaces";
}

export const requireWorkspace = cache(async (slug: string): Promise<WorkspaceContext> => {
  const user = await getCurrentUser();
  if (!user) {
    const requested = workspaceReturnPath((await headers()).get(workspaceRequestPathHeader));
    const next = requested?.slug === slug ? requested.href : `/w/${encodeURIComponent(slug)}/home`;
    if (await hasRequiredPasswordChange()) redirect(passwordChangeHref(next));
    redirect(signInHref(next));
  }

  const membership = await db.membership.findFirst({
    where: { userId: user.id, tenant: { slug }, ...workspaceAccessWhere },
    select: {
      ...workspaceMembershipSelect,
      tenant: { select: { id: true, slug: true, name: true } },
    },
  });
  if (!membership) notFound();

  const { tenant, ...scopedMembership } = membership;
  return { user, tenant, membership: scopedMembership };
});

export async function createSession(account: PasswordAccount, remember: boolean, upgradedHash?: string) {
  const jar = await cookies();
  const previousHashes = [tokenDigest(jar.get(SESSION_COOKIE)?.value), getPasswordChangeTokenHash(jar)]
    .filter((hash): hash is string => hash !== null);
  const { token, tokenHash } = issueToken();
  const { id: userId, passwordHash, mustChangePassword } = account;
  const requiresChange = mustChangePassword;
  const minutes = requiresChange ? PASSWORD_CHANGE_MINUTES : (remember ? REMEMBER_DAYS * 24 : SESSION_HOURS) * 60;
  const expiresAt = new Date(Date.now() + minutes * 60_000);
  const credential = { id: userId, passwordHash, mustChangePassword, legacyLoginDisabled: false };

  const result = await serializable(async (tx) => {
    const user = await tx.user.findUnique({ where: credential, select: { id: true } });
    if (!user) return { error: "Sign in again to continue." } as const;

    const membership = await tx.membership.findFirst({
      where: { userId, ...workspaceAccessWhere },
      select: { id: true },
    });
    if (!membership) return { error: "Your account has no workspace access. Contact your administrator." } as const;

    if (upgradedHash && !requiresChange) {
      const upgraded = await tx.user.updateMany({ where: credential, data: { passwordHash: upgradedHash } });
      if (upgraded.count !== 1) return { error: "Sign in again to continue." } as const;
    }
    await tx.session.deleteMany({
      where: { OR: [{ userId, expiresAt: { lte: new Date() } }, { tokenHash: { in: previousHashes } }] },
    });
    await tx.session.create({
      data: { userId, tokenHash: requiresChange ? passwordChangeTokenHash(token) : tokenHash, expiresAt },
    });
    return { requiresChange } as const;
  });

  if ("error" in result) return result;
  jar.delete(requiresChange ? SESSION_COOKIE : PASSWORD_CHANGE_COOKIE);
  jar.set(requiresChange ? PASSWORD_CHANGE_COOKIE : SESSION_COOKIE, token, {
    ...cookieOptions,
    ...(requiresChange || remember ? { expires: expiresAt } : {}),
  });
  return result;
}

function passwordChangeSession(tokenHash: string, now: Date) {
  return { tokenHash, expiresAt: { gt: now } };
}

async function findPasswordChangeUser(tokenHash: string) {
  const session = await db.session.findFirst({
    where: { ...passwordChangeSession(tokenHash, new Date()), user: passwordChangeAccount },
    select: { user: { select: { id: true, email: true, passwordHash: true } } },
  });
  return session?.user ?? null;
}

export async function hasRequiredPasswordChange() {
  const tokenHash = getPasswordChangeTokenHash(await cookies());
  return Boolean(tokenHash && await findPasswordChangeUser(tokenHash));
}

export async function completeRequiredPasswordChange(password: string) {
  const jar = await cookies();
  const tokenHash = getPasswordChangeTokenHash(jar);
  const user = tokenHash ? await findPasswordChangeUser(tokenHash) : null;
  const expired = { error: "Sign in again to update your password." };
  if (!tokenHash || !user) return expired;
  if (await verifyPasswordHash(password, user.passwordHash)) {
    return { error: "Choose a password different from your current password." };
  }
  const passwordHash = await encodePassword(password);
  const changed = await serializable(async (tx) => {
    const update = await tx.user.updateMany({
      where: {
        id: user.id,
        passwordHash: user.passwordHash,
        ...passwordChangeAccount,
        sessions: { some: passwordChangeSession(tokenHash, new Date()) },
      },
      data: { passwordHash, mustChangePassword: false },
    });
    if (update.count !== 1) return false;

    await tx.session.deleteMany({ where: { userId: user.id } });
    await tx.passwordResetToken.deleteMany({ where: { userId: user.id } });
    await tx.loginThrottle.deleteMany({ where: { key: digest(user.email) } });
    const memberships = await tx.membership.findMany({ where: { userId: user.id }, select: { tenantId: true } });
    if (memberships.length) {
      await tx.auditEvent.createMany({
        data: memberships.map(({ tenantId }) => ({
          tenantId, actorId: user.id, action: "identity.password-changed", entityType: "user",
          entityId: user.id, summary: "The account password was updated and active sessions were revoked.",
        })),
      });
    }
    return true;
  });
  if (!changed) return expired;

  jar.delete(PASSWORD_CHANGE_COOKIE);
  return { changed: true } as const;
}

export async function endSession() {
  const jar = await cookies();
  const tokenHashes = [tokenDigest(jar.get(SESSION_COOKIE)?.value), getPasswordChangeTokenHash(jar)]
    .filter((hash): hash is string => hash !== null);
  if (tokenHashes.length) await db.session.deleteMany({ where: { tokenHash: { in: tokenHashes } } });
  jar.delete(SESSION_COOKIE);
  jar.delete(PASSWORD_CHANGE_COOKIE);
}
