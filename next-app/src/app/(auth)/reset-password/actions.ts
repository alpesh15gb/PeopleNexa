"use server";

import { replacePassword } from "@/modules/identity/recovery";
import { readNewPassword, type IdentityFormState } from "@/modules/identity/validation";

export async function resetPassword(_: IdentityFormState, data: FormData): Promise<IdentityFormState> {
  const newPassword = readNewPassword(data);
  if (newPassword.error) return { error: newPassword.error };
  if (!await replacePassword(data.get("token"), newPassword.password)) {
    return { error: "This link has expired or was already used. Request a new password reset link." };
  }
  return { message: "Your password was updated. Sign in with your new password." };
}
