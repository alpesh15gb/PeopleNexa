import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { hasRequiredPasswordChange } from "@/lib/auth";
import { IdentityCard, NewPasswordFields } from "@/modules/identity/auth-card";
import { IdentityForm } from "@/modules/identity/identity-form";
import { changeRequiredPassword } from "./actions";

export const metadata: Metadata = { title: "Change password", robots: { index: false, follow: false } };

export default async function ChangePasswordPage() {
  if (!await hasRequiredPasswordChange()) redirect("/login");

  return (
    <IdentityCard title="Change password" description="Choose a new password before opening your workspace.">
      <IdentityForm action={changeRequiredPassword} submitLabel="Update password">
        <NewPasswordFields />
      </IdentityForm>
    </IdentityCard>
  );
}
