"use server";

import { redirect } from "next/navigation";
import { endSession, getCurrentUser } from "@/lib/auth";
import { clearPendingInvitation, rememberPendingInvitation } from "@/modules/identity/invitation-continuation";
import { acceptEmployeeInvitation, invitationPreview } from "@/modules/identity/invitations";
import { authenticatePassword, clearPasswordAttempts } from "@/modules/identity/security";
import { readNewPassword, type IdentityFormState } from "@/modules/identity/validation";

export async function continueInvitationSignIn(_: IdentityFormState, data: FormData): Promise<IdentityFormState> {
  const token = data.get("token");
  if (typeof token !== "string") return { error: "Ask your administrator for a new invitation link." };
  const invitation = await invitationPreview(token);
  if (!invitation || invitation.signInBlocked) return { error: "Ask your administrator for help with this invitation." };

  const invitePath = `/invite?token=${encodeURIComponent(token)}`;
  const current = await getCurrentUser();
  if (current && current.id === invitation.existingUserId) redirect(invitePath);
  if (current) await endSession();
  await clearPendingInvitation();
  if (!invitation.canSignIn) redirect(invitePath);
  await rememberPendingInvitation(token);
  redirect("/login");
}

export async function acceptInvitation(_: IdentityFormState, data: FormData): Promise<IdentityFormState> {
  const token = data.get("token");
  const invitation = await invitationPreview(token);
  if (!invitation) return { error: "This invitation is no longer valid. Ask your administrator for a new link." };
  if (invitation.signInBlocked) return { error: "Ask your workspace administrator to restore access to the invited account." };

  const workspaceHome = `/w/${encodeURIComponent(invitation.employee.tenant.slug)}/home`;
  const signInPath = `/login?${new URLSearchParams({ next: workspaceHome, invitationAccepted: "1" })}`;
  const current = await getCurrentUser();
  if (current && current.id !== invitation.existingUserId) return { error: "Switch to the invited account to continue." };
  if (invitation.existingUserId) {
    if (current?.id === invitation.existingUserId) {
      const result = await acceptEmployeeInvitation(token, { userId: current.id });
      if (result.message) {
        await clearPendingInvitation();
        redirect(workspaceHome);
      }
      return result;
    }
    if (invitation.canSignIn) return { error: "Sign in with the invited email to continue." };

    const password = data.get("accountPassword");
    if (typeof password !== "string" || !password || password.length > 256) return { error: "Enter your current password." };
    const authentication = await authenticatePassword(invitation.email, password);
    if ("error" in authentication) return { error: authentication.error };
    const result = await acceptEmployeeInvitation(token, { userId: authentication.user.id, verifiedHash: authentication.user.passwordHash });
    if (result.message) {
      await Promise.all([clearPasswordAttempts(invitation.email), clearPendingInvitation()]);
      redirect(signInPath);
    }
    return result;
  }

  const newPassword = readNewPassword(data);
  if ("error" in newPassword) return { error: newPassword.error };
  const result = await acceptEmployeeInvitation(token, { newPassword: newPassword.password });
  if (result.message) {
    await clearPendingInvitation();
    redirect(signInPath);
  }
  return result;
}
