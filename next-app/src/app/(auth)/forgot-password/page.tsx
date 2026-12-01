import type { Metadata } from "next";

import { IdentityCard } from "@/modules/identity/auth-card";
import { IdentityForm } from "@/modules/identity/identity-form";
import { forgotPassword } from "./actions";

export const metadata: Metadata = { title: "Forgot password", robots: { index: false, follow: false } };

export default function ForgotPasswordPage() {
  return (
    <IdentityCard title="Forgot password?" description="Enter your work email to request a password reset link.">
      <IdentityForm action={forgotPassword} submitLabel="Send reset link" hideFormOnSuccess>
        <label className="field">
          <span>Work email</span>
          <input name="email" type="email" autoComplete="email" maxLength={254} required />
        </label>
      </IdentityForm>
    </IdentityCard>
  );
}
