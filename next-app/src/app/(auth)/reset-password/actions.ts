"use server";

import { redirect } from "next/navigation";
import { signInHref } from "@/lib/sign-in-destination";
import { replacePassword } from "@/modules/identity/recovery";
import { readNewPassword, type IdentityFormState } from "@/modules/identity/validation";

export async function resetPassword(_: IdentityFormState, data: FormData): Promise<IdentityFormState> {
  const newPassword = readNewPassword(data);
  if (newPassword.error) return { error: newPassword.error };
  const updated = await replacePassword(data.get("token"), newPassword.password);
  if (updated === "choose-different-password") return { error: "Choose a password different from your current password." };
  if (!updated) {
    return { error: "This link has expired or was already used. Request a new password reset link." };
  }
  redirect(signInHref(undefined, true));
}
