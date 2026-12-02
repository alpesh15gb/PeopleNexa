import type { Metadata } from "next";
import Link from "next/link";

import { getCurrentUser } from "@/lib/auth";
import { IdentityCard, NewPasswordFields } from "@/modules/identity/auth-card";
import { IdentityForm } from "@/modules/identity/identity-form";
import { invitationRoleDescription } from "@/modules/identity/invitation-copy";
import { invitationPreview } from "@/modules/identity/invitations";
import { acceptInvitation, continueInvitationSignIn } from "./actions";

export const metadata: Metadata = { title: "Employee invitation", referrer: "strict-origin", robots: { index: false, follow: false } };

export default async function InvitationPage({ searchParams }: { searchParams: Promise<{ token?: string | string[] }> }) {
  const { token } = await searchParams;
  const [invitation, current] = await Promise.all([invitationPreview(token), getCurrentUser()]);

  if (!invitation || typeof token !== "string") {
    return <IdentityCard title="Invitation unavailable" description="Ask your workspace administrator to send a new link."><p>Invitation links expire after seven days.</p></IdentityCard>;
  }
  const ownExistingAccount = current !== null && current.id === invitation.existingUserId;
  const wrongAccount = current !== null && !ownExistingAccount;
  const description = invitationRoleDescription(invitation.role.key);
  return (
    <IdentityCard title={`Join ${invitation.employee.tenant.name}`} description={`${invitation.employee.firstName}, this invitation was sent to ${invitation.email}.`} showSignIn={invitation.signInBlocked}>
      <p><strong>{invitation.role.name}</strong>{description && <> · {description}</>}</p>
      {invitation.signInBlocked ? (
        <p>Ask your workspace administrator to restore access to the invited account.</p>
      ) : wrongAccount || (!current && invitation.canSignIn) ? (
        <>
          <p>{wrongAccount
            ? "You’re signed in with a different account. Switch to the invited account to continue."
            : "Use your existing People Nexa password. After signing in, you’ll return here to accept the invitation."}</p>
          <IdentityForm action={continueInvitationSignIn} submitLabel={wrongAccount ? "Switch accounts" : "Sign in to continue"}>
            <input type="hidden" name="token" value={token} />
          </IdentityForm>
          {wrongAccount && <p><Link href="/">Return to your workspace</Link></p>}
        </>
      ) : (
        <IdentityForm action={acceptInvitation} submitLabel="Accept invitation">
          <input type="hidden" name="token" value={token} />
          {invitation.existingUserId && !ownExistingAccount && (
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
