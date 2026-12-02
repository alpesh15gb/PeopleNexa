import { normalizeEmail } from "./validation";

export function invitationRoleDescription(key: string) {
  if (key === "EMPLOYEE") return "Access to their own profile, requests, and timesheets.";
  if (key === "MANAGER") return "Employee access plus review and approval for their direct reports.";
  return null;
}

export function invitationStatus(invitation: {
  acceptedAt: Date | null;
  revokedAt: Date | null;
  expiresAt: Date;
  email: string;
}, workEmail: string | null, now: Date) {
  if (invitation.acceptedAt) return "Accepted";
  if (invitation.revokedAt) return "Revoked";
  if (invitation.expiresAt <= now) return "Expired";
  if (invitation.email !== normalizeEmail(workEmail ?? "")) return "Email changed";
  return "Awaiting acceptance";
}

export function invitationDeliveryLabel(invitation: {
  deliveryStatus: "SENDING" | "EMAIL_ACCEPTED" | "LOCAL_SAVED" | "FAILED" | null;
  updatedAt: Date;
}, now: Date) {
  switch (invitation.deliveryStatus) {
    case "EMAIL_ACCEPTED": return "Handed to mail service";
    case "LOCAL_SAVED": return "Saved locally";
    case "FAILED": return "Delivery failed";
    case "SENDING": return now.getTime() - invitation.updatedAt.getTime() < 30_000 ? "Sending" : "Delivery not confirmed";
    default: return "Not recorded";
  }
}
