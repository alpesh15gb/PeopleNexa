import "server-only";

import { cookies } from "next/headers";
import { invitationPreview } from "./invitations";

const pendingCookie = "peoplenexa_pending_invitation";

export async function rememberPendingInvitation(token: string) {
  const jar = await cookies();
  jar.set(pendingCookie, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 30 * 60,
  });
}

export async function pendingInvitationPath(userId: string) {
  const token = (await cookies()).get(pendingCookie)?.value;
  if (!token) return null;
  const invitation = await invitationPreview(token);
  if (!invitation || invitation.existingUserId !== userId || !invitation.canSignIn) return null;
  return `/invite?token=${encodeURIComponent(token)}`;
}

export async function clearPendingInvitation() {
  (await cookies()).delete(pendingCookie);
}
