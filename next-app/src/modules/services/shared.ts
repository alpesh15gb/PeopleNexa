import "server-only";
import { revalidatePath } from "next/cache";
import { notFound, redirect } from "next/navigation";
import type { Prisma } from "@prisma/client";
import { can, hasTenantGrant, type WorkspaceContext } from "@/lib/access";
import { requireWorkspace } from "@/lib/auth";

export class FormError extends Error {}

export function textField(form: FormData, name: string, max: number, required = true) {
  const raw = form.get(name);
  const value = typeof raw === "string" ? raw.trim() : "";
  if ((required && !value) || value.length > max) throw new FormError(`Check the ${name} field.`);
  return value;
}

export function idField(form: FormData, name = "id") {
  const value = textField(form, name, 36);
  if (!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(value)) {
    throw new FormError("The selected record is unavailable.");
  }
  return value;
}

export function versionField(form: FormData) {
  const version = Number(textField(form, "version", 10));
  if (!Number.isSafeInteger(version) || version < 1 || version > 2147483646) throw new FormError("Reload the record and try again.");
  return version;
}

export function checkChanged(count: number) {
  if (count !== 1) throw new FormError("The record changed. Reload it and try again.");
}

export function audit(
  actor: WorkspaceContext,
  entityType: string,
  entityId: string,
  action: string,
  summary: string,
): Prisma.AuditEventUncheckedCreateInput {
  return { tenantId: actor.tenant.id, actorId: actor.user.id, entityType, entityId, action, summary };
}

export function requireManage(actor: WorkspaceContext, resource: string) {
  if (!hasTenantGrant(actor, resource, "manage")) throw new FormError("You do not have permission for this action.");
}

export async function servicePage(slug: string, resource: string) {
  const workspace = await requireWorkspace(slug);
  if (!can(workspace, resource, "read")) notFound();
  return workspace;
}

export async function formAction(
  slug: string,
  resource: string,
  route: string,
  operation: (workspace: WorkspaceContext) => Promise<void | string>,
) {
  const workspace = await servicePage(slug, resource);
  const path = `/w/${workspace.tenant.slug}/${route}`;
  let outcome: void | string;
  try {
    outcome = await operation(workspace);
  } catch (error) {
    if (error instanceof FormError) redirect(`${path}?error=${encodeURIComponent(error.message)}`);
    throw error;
  }
  revalidatePath(path);
  // An operation may name its outcome so the page can show a specific confirmation.
  redirect(`${path}?saved=${encodeURIComponent(outcome || "1")}`);
}
