import "server-only";

import { createHash, randomBytes, randomInt, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { Prisma } from "@prisma/client";
import { compare } from "bcryptjs";

import { workspaceAccessWhere, type WorkspaceContext } from "@/lib/access";
import { db } from "@/lib/db";

const deriveKey = promisify(scrypt);
const dummySalt = "93e9491ce6a7eecd50f8db3911529536";
const attemptLimit = 8;
const attemptWindow = 15 * 60_000;

export type PasswordAccount = { id: string; passwordHash: string; mustChangePassword: boolean };

export function issueToken() {
  const token = randomBytes(32).toString("hex");
  return { token, tokenHash: digest(token) };
}

export function digest(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

export function tokenDigest(token: unknown) {
  return typeof token === "string" && /^[a-f0-9]{64}$/.test(token) ? digest(token) : null;
}

export async function encodePassword(password: string) {
  const salt = randomBytes(16).toString("hex");
  const hash = (await deriveKey(password, salt, 64)) as Buffer;
  return `scrypt$${salt}$${hash.toString("hex")}`;
}

export function isLegacyPasswordHash(hash: string) {
  return hash.length === 60 && /^\$2[aby]\$(?:0[4-9]|1[0-2])\$[./A-Za-z0-9]{53}$/.test(hash);
}

export async function verifyPasswordHash(password: string, passwordHash?: string) {
  if (passwordHash && isLegacyPasswordHash(passwordHash)) return compare(password, passwordHash);

  const match = passwordHash?.match(/^scrypt\$([a-f0-9]{32})\$([a-f0-9]{128})$/);
  const actual = (await deriveKey(password, match?.[1] ?? dummySalt, 64)) as Buffer;
  return !!match && timingSafeEqual(actual, Buffer.from(match[2], "hex"));
}

async function reservePasswordAttempt(key: string) {
  const now = new Date();
  const cutoff = new Date(now.getTime() - attemptWindow);
  if (randomInt(64) === 0) {
    const retentionCutoff = new Date(now.getTime() - 24 * 60 * 60_000);
    await db.loginThrottle.deleteMany({ where: { windowStartedAt: { lt: retentionCutoff } } });
  }
  const reservations = await db.$queryRaw<{ attempts: number }[]>`
    INSERT INTO "LoginThrottle" ("key", "windowStartedAt", "attempts")
    VALUES (${key}, ${now}, 1)
    ON CONFLICT ("key") DO UPDATE SET
      "attempts" = CASE
        WHEN "LoginThrottle"."windowStartedAt" <= ${cutoff} THEN 1
        ELSE "LoginThrottle"."attempts" + 1
      END,
      "windowStartedAt" = CASE
        WHEN "LoginThrottle"."windowStartedAt" <= ${cutoff} THEN ${now}
        ELSE "LoginThrottle"."windowStartedAt"
      END
    WHERE "LoginThrottle"."windowStartedAt" <= ${cutoff}
       OR "LoginThrottle"."attempts" < ${attemptLimit}
    RETURNING "attempts"
  `;
  return reservations.length > 0;
}

export async function authenticatePassword(email: string, password: string) {
  if (!await reservePasswordAttempt(digest(email))) {
    return { error: "Too many attempts. Try again in 15 minutes." } as const;
  }
  const user = await db.user.findUnique({
    where: { email },
    select: { id: true, passwordHash: true, mustChangePassword: true, legacyLoginDisabled: true },
  });
  const valid = await verifyPasswordHash(password, user?.legacyLoginDisabled ? undefined : user?.passwordHash);
  if (!user || !valid) {
    return { error: "Email or password is incorrect." } as const;
  }
  return { user } as const;
}

export async function clearPasswordAttempts(email: string) {
  await db.loginThrottle.deleteMany({ where: { key: digest(email) } });
}

export function isPrismaError(error: unknown, code: string) {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === code;
}

export async function serializable<T>(work: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await db.$transaction(work, { isolationLevel: "Serializable" });
    } catch (error) {
      if (!isPrismaError(error, "P2034") || attempt === 2) throw error;
    }
  }
}

export async function hasCurrentManageGrant(
  tx: Prisma.TransactionClient,
  context: WorkspaceContext,
  resource: "invitations" | "organization" | "role",
) {
  return Boolean(await tx.membership.findFirst({
    where: {
      id: context.membership.id,
      userId: context.user.id,
      tenantId: context.tenant.id,
      role: { grants: { some: { resource, action: "manage", scope: "ALL" } } },
      ...workspaceAccessWhere,
    },
    select: { id: true },
  }));
}
