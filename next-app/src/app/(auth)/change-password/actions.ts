"use server";

import { redirect } from "next/navigation";

import { completeRequiredPasswordChange } from "@/lib/auth";
import { signInHref } from "@/lib/sign-in-destination";
import { isPrismaError } from "@/modules/identity/security";
import { readNewPassword, type IdentityFormState } from "@/modules/identity/validation";

export async function changeRequiredPassword(_: IdentityFormState, data: FormData): Promise<IdentityFormState> {
  const newPassword = readNewPassword(data);
  if (newPassword.error) return { error: newPassword.error };
  const changed = await completeRequiredPasswordChange(newPassword.password).catch((error: unknown) => {
    if (isPrismaError(error, "P2034")) return { error: "Sign in again to update your password." };
    throw error;
  });
  if ("error" in changed) return { error: changed.error };
  redirect(signInHref(data.get("next"), true));
}
