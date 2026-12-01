import "server-only";

import { db } from "@/lib/db";
import { deliverIdentityNotice, identityDeliveryMode, identityLink } from "./delivery";
import { digest, encodePassword, issueToken, serializable, tokenDigest, verifyPasswordHash } from "./security";

const resetLifetime = 45 * 60_000;
const quietPeriod = 60_000;
const limitWindow = 30 * 60_000;
const requestLimit = 3;

async function reserveResetRequest(email: string) {
  const key = digest(`password-reset:${email}`);
  const now = new Date();
  const cutoff = new Date(now.getTime() - limitWindow);
  const rows = await db.$queryRaw<{ attempts: number }[]>`
    INSERT INTO "LoginThrottle" ("key", "windowStartedAt", "attempts") VALUES (${key}, ${now}, 1)
    ON CONFLICT ("key") DO UPDATE SET
      "attempts" = CASE WHEN "LoginThrottle"."windowStartedAt" <= ${cutoff} THEN 1 ELSE "LoginThrottle"."attempts" + 1 END,
      "windowStartedAt" = CASE WHEN "LoginThrottle"."windowStartedAt" <= ${cutoff} THEN ${now} ELSE "LoginThrottle"."windowStartedAt" END
    WHERE "LoginThrottle"."windowStartedAt" <= ${cutoff} OR "LoginThrottle"."attempts" < ${requestLimit}
    RETURNING "attempts"
  `;
  return rows.length === 1;
}

export async function requestPasswordReset(email: string) {
  if (identityDeliveryMode() === "unavailable" || !await reserveResetRequest(email)) return;

  const user = await db.user.findUnique({
    where: { email, legacyLoginDisabled: false, memberships: { some: {} } },
    select: { id: true },
  });
  if (!user) return;

  const { token, tokenHash } = issueToken();
  const link = identityLink("/reset-password", token);
  const issuedAt = new Date();
  const expiresAt = new Date(issuedAt.getTime() + resetLifetime);
  const recent = new Date(issuedAt.getTime() - quietPeriod);
  const issued = await db.$executeRaw`
    INSERT INTO "PasswordResetToken" ("userId", "tokenHash", "issuedAt", "expiresAt")
    VALUES (CAST(${user.id} AS UUID), ${tokenHash}, ${issuedAt}, ${expiresAt})
    ON CONFLICT ("userId") DO UPDATE SET
      "tokenHash" = EXCLUDED."tokenHash",
      "issuedAt" = EXCLUDED."issuedAt",
      "expiresAt" = EXCLUDED."expiresAt",
      "consumedAt" = NULL
    WHERE "PasswordResetToken"."issuedAt" <= ${recent} OR "PasswordResetToken"."consumedAt" IS NOT NULL
  `;
  if (issued !== 1) return;
  try {
    await deliverIdentityNotice({
      to: email,
      subject: "Reset your People Nexa password",
      text: `Use the link below to reset your People Nexa password within 45 minutes. If you did not request this reset, you can ignore this email.\n\n${link}`,
    });
  } catch {
    await db.passwordResetToken.deleteMany({ where: { userId: user.id, tokenHash } });
  }
}

export async function resetIsAvailable(token: unknown) {
  const tokenHash = tokenDigest(token);
  if (!tokenHash) return false;
  const reset = await db.passwordResetToken.findFirst({
    where: { tokenHash, expiresAt: { gt: new Date() }, consumedAt: null, user: { legacyLoginDisabled: false } },
    select: { userId: true },
  });
  return Boolean(reset);
}

export async function replacePassword(token: unknown, password: string) {
  const tokenHash = tokenDigest(token);
  if (!tokenHash || !await resetIsAvailable(token)) return false;
  const passwordHash = await encodePassword(password);

  return serializable(async (tx) => {
    const now = new Date();
    const reset = await tx.passwordResetToken.findFirst({
      where: { tokenHash, expiresAt: { gt: now }, consumedAt: null, user: { legacyLoginDisabled: false } },
      select: {
        userId: true,
        user: { select: { email: true, passwordHash: true, mustChangePassword: true, memberships: { select: { tenantId: true } } } },
      },
    });
    if (!reset) return false;
    if (reset.user.mustChangePassword && await verifyPasswordHash(password, reset.user.passwordHash)) {
      return "choose-different-password" as const;
    }

    const claim = await tx.passwordResetToken.updateMany({
      where: { userId: reset.userId, tokenHash, expiresAt: { gt: now }, consumedAt: null },
      data: { consumedAt: now },
    });
    if (claim.count !== 1) return false;

    await tx.user.update({ where: { id: reset.userId }, data: { passwordHash, mustChangePassword: false } });
    await tx.session.deleteMany({ where: { userId: reset.userId } });
    await tx.loginThrottle.deleteMany({ where: { key: digest(reset.user.email) } });
    if (reset.user.memberships.length) {
      await tx.auditEvent.createMany({
        data: reset.user.memberships.map(({ tenantId }) => ({
          tenantId, actorId: reset.userId, action: "identity.password-reset", entityType: "user",
          entityId: reset.userId, summary: "The account password was reset and active sessions were revoked.",
        })),
      });
    }
    return true;
  });
}
