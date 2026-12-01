"use server";

import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { acceptEmployeeInvitation, invitationPreview } from "@/modules/identity/invitations";
import { authenticatePassword, clearPasswordAttempts } from "@/modules/identity/security";
import { readNewPassword, type IdentityFormState } from "@/modules/identity/validation";

export async function acceptInvitation(_: IdentityFormState, data: FormData): Promise<IdentityFormState> {
  const token = data.get("token");
  const invitation = await invitationPreview(token);
  if (!invitation) return { error: "This invitation is no longer valid. Ask your administrator for a new link." };

  const current = await getCurrentUser();
  if (invitation.existingUserId) {
    if (current?.id === invitation.existingUserId) {
      const result = await acceptEmployeeInvitation(token, { userId: current.id });
      if (result.message) redirect(`/w/${encodeURIComponent(invitation.employee.tenant.slug)}/home`);
      return result;
    }
    if (invitation.canSignIn) return { error: "Sign in with the invited email, then open this invitation link again." };

    const password = data.get("accountPassword");
    if (typeof password !== "string" || !password || password.length > 256) return { error: "Enter your current password." };
    const authentication = await authenticatePassword(invitation.email, password);
    if ("error" in authentication) return { error: authentication.error };
    const result = await acceptEmployeeInvitation(token, { userId: authentication.user.id, verifiedHash: authentication.user.passwordHash });
    if (result.message) await clearPasswordAttempts(invitation.email);
    return result;
  }

  const newPassword = readNewPassword(data);
  if ("error" in newPassword) return { error: newPassword.error };
  return acceptEmployeeInvitation(token, { newPassword: newPassword.password });
}
