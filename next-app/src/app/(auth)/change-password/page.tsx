import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { hasRequiredPasswordChange } from "@/lib/auth";
import { signInHref, workspaceReturnPath } from "@/lib/sign-in-destination";
import { IdentityCard, NewPasswordFields } from "@/modules/identity/auth-card";
import { IdentityForm } from "@/modules/identity/identity-form";
import { changeRequiredPassword } from "./actions";

export const metadata: Metadata = { title: "Change password", robots: { index: false, follow: false } };

export default async function ChangePasswordPage({ searchParams }: { searchParams: Promise<{ next?: string | string[] }> }) {
  const next = workspaceReturnPath((await searchParams).next)?.href;
  if (!await hasRequiredPasswordChange()) redirect(signInHref(next));

  return (
    <IdentityCard title="Change password" description="Choose a new password before opening your workspace." backHref={signInHref(next)}>
      <IdentityForm action={changeRequiredPassword} submitLabel="Update password">
        {next && <input type="hidden" name="next" value={next} />}
        <NewPasswordFields />
      </IdentityForm>
    </IdentityCard>
  );
}
