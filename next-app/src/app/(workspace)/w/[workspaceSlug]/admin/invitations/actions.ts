"use server";

import { revalidatePath } from "next/cache";
import { hasTenantGrant } from "@/lib/access";
import { requireWorkspace } from "@/lib/auth";
import { revokeEmployeeInvitation, sendEmployeeInvitation } from "@/modules/identity/invitations";
import { readField, uuidPattern, type IdentityFormState } from "@/modules/identity/validation";

export async function issueInvitation(_: IdentityFormState, data: FormData): Promise<IdentityFormState> {
  const slug = readField(data, "workspaceSlug", 100);
  const employeeId = readField(data, "employeeId", 36);
  const roleId = readField(data, "roleId", 36);
  if (!slug || !uuidPattern.test(employeeId) || !uuidPattern.test(roleId)) return { error: "Choose an employee and role." };

  const context = await requireWorkspace(slug);
  if (!hasTenantGrant(context, "invitations", "manage")) return { error: "You cannot manage employee invitations." };
  const result = await sendEmployeeInvitation(context, employeeId, roleId);
  revalidatePath(`/w/${slug}/admin/invitations`);
  revalidatePath(`/w/${slug}/people/${employeeId}`);
  revalidatePath(`/w/${slug}/people/hierarchy`);
  revalidatePath(`/w/${slug}/admin/audit`);
  return result;
}

export async function revokeInvitation(_: IdentityFormState, data: FormData): Promise<IdentityFormState> {
  const slug = readField(data, "workspaceSlug", 100);
  const invitationId = readField(data, "invitationId", 36);
  if (!slug || !uuidPattern.test(invitationId)) return { error: "Choose an invitation." };

  const context = await requireWorkspace(slug);
  if (!hasTenantGrant(context, "invitations", "manage")) return { error: "You cannot manage employee invitations." };
  const { employeeId, ...result } = await revokeEmployeeInvitation(context, invitationId);
  if (employeeId) {
    revalidatePath(`/w/${slug}/admin/invitations`);
    revalidatePath(`/w/${slug}/people/${employeeId}`);
    revalidatePath(`/w/${slug}/people/hierarchy`);
    revalidatePath(`/w/${slug}/admin/audit`);
  }
  return result;
}
