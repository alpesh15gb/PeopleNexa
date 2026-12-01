import "server-only";

import { createHash, randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { cache } from "react";

import { workspaceAccessWhere, type WorkspaceContext } from "@/lib/access";
import { db } from "@/lib/db";

const SESSION_COOKIE = "northstar_session";
const SESSION_HOURS = 12;
const REMEMBER_DAYS = 30;
const userSelect = { id: true, name: true, email: true } as const;

function hashToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

function getTokenHash(token: string | undefined) {
  return token && /^[a-f0-9]{64}$/.test(token) ? hashToken(token) : null;
}

export const getCurrentUser = cache(async () => {
  const tokenHash = getTokenHash((await cookies()).get(SESSION_COOKIE)?.value);
  if (!tokenHash) return null;

  const session = await db.session.findFirst({
    where: { tokenHash, expiresAt: { gt: new Date() } },
    select: { user: { select: userSelect } },
  });
  return session?.user ?? null;
});

export async function getDefaultWorkspaceSlug(userId: string) {
  const membership = await db.membership.findFirst({
    where: { userId, ...workspaceAccessWhere },
    orderBy: { tenant: { slug: "asc" } },
    select: { tenant: { select: { slug: true } } },
  });
  return membership?.tenant.slug ?? null;
}

export const requireWorkspace = cache(async (slug: string): Promise<WorkspaceContext> => {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const membership = await db.membership.findFirst({
    where: { userId: user.id, tenant: { slug }, ...workspaceAccessWhere },
    select: {
      id: true,
      employeeId: true,
      tenant: { select: { id: true, slug: true, name: true } },
      role: {
        select: {
          id: true,
          key: true,
          name: true,
          grants: { select: { resource: true, action: true, scope: true } },
        },
      },
    },
  });
  if (!membership) notFound();

  const { tenant, ...scopedMembership } = membership;
  return { user, tenant, membership: scopedMembership };
});

export async function createSession(userId: string, remember: boolean) {
  const jar = await cookies();
  const previousHash = getTokenHash(jar.get(SESSION_COOKIE)?.value);
  const token = randomBytes(32).toString("hex");
  const hours = remember ? REMEMBER_DAYS * 24 : SESSION_HOURS;
  const expiresAt = new Date(Date.now() + hours * 60 * 60 * 1_000);

  const operations = [
    db.session.deleteMany({
      where: { userId, expiresAt: { lte: new Date() } },
    }),
    db.session.create({ data: { userId, tokenHash: hashToken(token), expiresAt } }),
  ];
  if (previousHash) operations.push(db.session.deleteMany({ where: { tokenHash: previousHash } }));
  await db.$transaction(operations);

  jar.set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    ...(remember ? { expires: expiresAt } : {}),
  });
}

export async function endSession() {
  const jar = await cookies();
  const tokenHash = getTokenHash(jar.get(SESSION_COOKIE)?.value);
  if (tokenHash) await db.session.deleteMany({ where: { tokenHash } });
  jar.delete(SESSION_COOKIE);
}
