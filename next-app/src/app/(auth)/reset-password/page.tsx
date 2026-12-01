import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";

import { IdentityCard, NewPasswordFields } from "@/modules/identity/auth-card";
import { IdentityForm } from "@/modules/identity/identity-form";
import { resetIsAvailable } from "@/modules/identity/recovery";
import { resetPassword } from "./actions";

export const metadata: Metadata = { title: "Reset password", referrer: "no-referrer", robots: { index: false, follow: false } };

export default async function ResetPasswordPage({ searchParams }: { searchParams: Promise<{ token?: string | string[] }> }) {
  await connection();
  const { token } = await searchParams;
  const valid = typeof token === "string" && await resetIsAvailable(token);

  return (
    <IdentityCard title="Reset password" description={valid ? "Choose a new password for your account." : "This link has expired or was already used."}>
      {valid ? (
        <IdentityForm action={resetPassword} submitLabel="Update password" hideFormOnSuccess>
          <input type="hidden" name="token" value={token} />
          <NewPasswordFields />
        </IdentityForm>
      ) : <Link className="button button-primary" href="/forgot-password">Request a new link</Link>}
    </IdentityCard>
  );
}
