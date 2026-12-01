"use server";

import { revalidatePath } from "next/cache";
import { hasTenantGrant } from "@/lib/access";
import { requireWorkspace } from "@/lib/auth";
import { createOrganizationEntry, organizationKind, updateOrganization, updateOrganizationEntry, validTimeZone } from "@/modules/identity/organization";
import { normalizeEmail, readField, uuidPattern, type IdentityFormState } from "@/modules/identity/validation";

function readVersion(data: FormData) {
  const value = readField(data, "version", 9);
  return /^\d+$/.test(value) ? Number(value) : -1;
}

function refreshOrganization(slug: string, result: IdentityFormState) {
  if (result.message) revalidatePath(`/w/${slug}`, "layout");
  return result;
}

async function organizationContext(data: FormData) {
  const slug = readField(data, "workspaceSlug", 100);
  if (!slug) return null;
  const context = await requireWorkspace(slug);
  return hasTenantGrant(context, "organization", "manage") ? context : null;
}

export async function saveOrganizationSettings(_: IdentityFormState, data: FormData): Promise<IdentityFormState> {
  const context = await organizationContext(data);
  if (!context) return { error: "You cannot manage organization settings." };
  const name = readField(data, "name", 100);
  const legalName = readField(data, "legalName", 160) || null;
  const timeZone = readField(data, "timeZone", 80);
  const submittedEmail = data.get("contactEmail");
  const email = typeof submittedEmail === "string" ? submittedEmail.trim() : "";
  const contactEmail = normalizeEmail(email) || null;
  const version = readVersion(data);

  if (!name || version < 0) return { error: "Enter the workspace display name." };
  if (!validTimeZone(timeZone)) return { error: "Enter a valid IANA timezone, such as Asia/Kolkata." };
  if (email && !contactEmail) return { error: "Enter a valid contact email address." };
  const submittedLegalName = data.get("legalName");
  if (typeof submittedLegalName === "string" && submittedLegalName.trim().length > 160) {
    return { error: "Use at most 160 characters for the legal name." };
  }

  return refreshOrganization(context.tenant.slug, await updateOrganization(context, { name, legalName, timeZone, contactEmail, version }));
}

export async function addOrganizationEntry(_: IdentityFormState, data: FormData): Promise<IdentityFormState> {
  const context = await organizationContext(data);
  if (!context) return { error: "You cannot manage organization settings." };
  const kind = organizationKind(readField(data, "kind", 16));
  const name = readField(data, "name", 100);
  if (!kind || !name) return { error: "Enter a reference entry name." };
  return refreshOrganization(context.tenant.slug, await createOrganizationEntry(context, kind, name));
}

export async function changeOrganizationEntry(_: IdentityFormState, data: FormData): Promise<IdentityFormState> {
  const context = await organizationContext(data);
  if (!context) return { error: "You cannot manage organization settings." };
  const id = readField(data, "id", 36);
  const operation = data.get("operation");
  const name = readField(data, "name", 100);
  const version = readVersion(data);
  if (!uuidPattern.test(id) || version < 1 || (operation !== "rename" && operation !== "archive" && operation !== "restore")) {
    return { error: "Choose a valid reference entry and action." };
  }
  if (operation === "rename" && !name) return { error: "Enter the new name." };
  return refreshOrganization(context.tenant.slug, await updateOrganizationEntry(context, id, version, operation, name));
}
