import type { Metadata } from "next";

import { getCurrentUser } from "@/lib/auth";
import { IdentityCard, NewPasswordFields } from "@/modules/identity/auth-card";
import { IdentityForm } from "@/modules/identity/identity-form";
import { invitationPreview } from "@/modules/identity/invitations";
import { acceptInvitation } from "./actions";

export const metadata: Metadata = { title: "Employee invitation", referrer: "no-referrer", robots: { index: false, follow: false } };

export default async function InvitationPage({ searchParams }: { searchParams: Promise<{ token?: string | string[] }> }) {
  const { token } = await searchParams;
  const [invitation, current] = await Promise.all([invitationPreview(token), getCurrentUser()]);

  if (!invitation) {
    return <IdentityCard title="Invitation unavailable" description="Ask your workspace administrator to send a new link."><p>Invitation links expire after seven days.</p></IdentityCard>;
  }
  const ownExistingAccount = current && invitation.existingUserId === current.id;
  const needsCurrentPassword = invitation.existingUserId && !ownExistingAccount;
  return (
    <IdentityCard title={`Join ${invitation.employee.tenant.name}`} description={`${invitation.employee.firstName}, you were invited using ${invitation.email}.`}>
      {needsCurrentPassword && invitation.canSignIn ? (
        <p>Sign in with the invited email, then follow this invitation link again.</p>
      ) : (
        <IdentityForm action={acceptInvitation} submitLabel="Accept invitation" hideFormOnSuccess>
          <input type="hidden" name="token" value={typeof token === "string" ? token : ""} />
          {needsCurrentPassword && (
            <label className="field">
              <span>Current password</span>
              <input type="password" name="accountPassword" autoComplete="current-password" maxLength={256} required />
            </label>
          )}
          {!invitation.existingUserId && <NewPasswordFields />}
        </IdentityForm>
      )}
    </IdentityCard>
  );
}
