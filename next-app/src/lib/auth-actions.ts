"use server";

import { redirect } from "next/navigation";

import { createSession, endSession, getDefaultWorkspaceSlug } from "@/lib/auth";
import { authenticatePassword, clearPasswordAttempts } from "@/modules/identity/security";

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
  const slug = await getDefaultWorkspaceSlug(user.id);
  if (!slug) return { error: "Your account has no workspace access. Contact your administrator.", email };

  await clearPasswordAttempts(email);
  await createSession(user.id, formData.get("remember") === "on");
  redirect(`/w/${encodeURIComponent(slug)}/home`);
}

export async function logout() {
  await endSession();
  redirect("/login");
}
