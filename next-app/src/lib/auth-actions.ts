"use server";

import { redirect } from "next/navigation";

import { createSession, endSession, workspaceDestination } from "@/lib/auth";
import { passwordChangeHref } from "@/lib/sign-in-destination";
import { clearPendingInvitation, pendingInvitationPath } from "@/modules/identity/invitation-continuation";
import { authenticatePassword, clearPasswordAttempts, encodePassword, isLegacyPasswordHash, isPrismaError } from "@/modules/identity/security";

export type LoginState = { error?: string; email?: string };

export async function login(_previous: LoginState, formData: FormData): Promise<LoginState> {
  const submittedEmail = formData.get("email");
  const password = formData.get("password");
  const email = typeof submittedEmail === "string" ? submittedEmail.trim().toLowerCase() : "";

  if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
      || typeof password !== "string" || !password || password.length > 256) {
    return { error: "Enter your work email and password.", email: email.slice(0, 254) };
  }

  const result = await authenticatePassword(email, password);
  if ("error" in result) return { error: result.error, email };
  const { user } = result;
  const upgradedHash = !user.mustChangePassword && isLegacyPasswordHash(user.passwordHash)
    ? await encodePassword(password) : undefined;
  const session = await createSession(user, formData.get("remember") === "on", upgradedHash).catch((error: unknown) => {
    if (isPrismaError(error, "P2034")) return { error: "Sign in again to continue." } as const;
    throw error;
  });
  if ("error" in session) return { error: session.error, email };

  await clearPasswordAttempts(email);
  const next = formData.get("next");
  if (session.requiresChange) redirect(passwordChangeHref(next));
  redirect(await pendingInvitationPath(user.id) ?? await workspaceDestination(user.id, next));
}

export async function logout() {
  await endSession();
  await clearPendingInvitation();
  redirect("/login");
}
