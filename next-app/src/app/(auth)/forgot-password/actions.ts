"use server";

import { after } from "next/server";
import { requestPasswordReset } from "@/modules/identity/recovery";
import { normalizeEmail, readField, type IdentityFormState } from "@/modules/identity/validation";

export async function forgotPassword(_: IdentityFormState, data: FormData): Promise<IdentityFormState> {
  const email = normalizeEmail(readField(data, "email", 254));
  if (!email) return { error: "Enter a valid work email." };
  after(async () => {
    try {
      await requestPasswordReset(email);
    } catch {
      console.error("People Nexa could not process a password reset request.");
    }
  });
  return { message: "If an account exists for that address, you’ll receive a link to reset your password." };
}
