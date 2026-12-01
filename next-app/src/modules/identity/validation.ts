export type IdentityFormState = { error?: string; message?: string };

export const uuidPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

export function readField(data: FormData, name: string, max: number) {
  const value = data.get(name);
  if (typeof value !== "string") return "";
  const trimmed = value.trim();
  return trimmed.length <= max ? trimmed : "";
}

export function normalizeEmail(value: string) {
  const email = value.trim().toLowerCase();
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : "";
}

export function readNewPassword(data: FormData) {
  const password = data.get("password");
  const confirmation = data.get("confirmation");
  if (typeof password !== "string" || password.length < 12 || password.length > 256 || !password.trim()) {
    return { error: "Use a password with 12 to 256 characters." } as const;
  }
  if (password !== confirmation) return { error: "The passwords must match." } as const;
  return { password } as const;
}
