import "server-only";
import { slots } from "@/modules/workforce/roster-time";

import { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { notFound, redirect } from "next/navigation";

import { can, hasTenantGrant, workspaceAccessWhere, type WorkspaceContext } from "@/lib/access";
import { requireWorkspace } from "@/lib/auth";
import { db } from "@/lib/db";
import { moduleEmployeeWhere } from "@/lib/module-access";

export type TalentResource = "recruiting" | "onboarding" | "training" | "goals" | "performance" | "pulse" | "career";
export type TalentTransaction = Prisma.TransactionClient;
export type TalentPerson = { id: string; firstName: string; lastName: string; managerId: string | null; status?: string };

class TalentInputError extends Error {}

export function ensure(condition: unknown, message: string): asserts condition {
  if (!condition) throw new TalentInputError(message);
}

export function field(form: FormData, name: string, length = 120, required = true) {
  const value = form.get(name);
  const result = typeof value === "string" ? value.trim() : "";
  ensure((!required || result.length > 0) && result.length <= length, `Enter a valid ${name}.`);
  return result;
}

export function validId(value: string) {
  return /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);
}

export function idField(form: FormData, name: string, required = true) {
  const value = field(form, name, 36, required);
  ensure((!required && !value) || validId(value), `Select a valid ${name}.`);
  return value || null;
}

export function option<T extends string>(form: FormData, name: string, values: readonly T[]) {
  const value = field(form, name);
  ensure(values.includes(value as T), `Select a valid ${name}.`);
  return value as T;
}

export function integer(form: FormData, name: string, min: number, max: number) {
  const value = Number(field(form, name));
  ensure(Number.isInteger(value) && value >= min && value <= max, `${name} must be between ${min} and ${max}.`);
  return value;
}

export function day(form: FormData, name: string) {
  const value = field(form, name, 10);
  ensure(/^\d{4}-\d{2}-\d{2}$/.test(value), `Enter a valid ${name}.`);
  const date = new Date(`${value}T00:00:00.000Z`);
  ensure(Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value, `Enter a valid ${name}.`);
  return date;
}

/** Reads a date-and-time field entered as local time in the workspace time zone. */
export function instant(form: FormData, name: string, timeZone = "UTC") {
  const value = field(form, name, 16);
  ensure(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value), `Enter a valid ${name}.`);
  const date = slots(value, timeZone)[0];
  ensure(date, `Enter a valid ${name}. A clock change can skip some times.`);
  return date;
}

export function lines(form: FormData, name: string) {
  const values = field(form, name, 3500).split(/\r?\n/).map((value) => value.trim()).filter(Boolean);
  ensure(values.length >= 1 && values.length <= 20 && values.every((value) => value.length <= 180), "Enter 1 to 20 lines with up to 180 characters each.");
  return values;
}

export function readLines(value: Prisma.JsonValue) {
  return Array.isArray(value) ? value.filter((line): line is string => typeof line === "string") : [];
}

export async function talentContext(slug: string, resource: TalentResource) {
  const workspace = await requireWorkspace(slug);
  if (!can(workspace, resource, "read")) notFound();
  return { workspace, tenantId: workspace.tenant.id, manager: hasTenantGrant(workspace, resource, "manage") };
}

const staffSelect = { id: true, firstName: true, lastName: true, managerId: true, status: true } as const;

export function peopleFor(workspace: WorkspaceContext, resource: TalentResource, action = "read") {
  return db.employee.findMany({
    where: moduleEmployeeWhere(workspace, resource, action),
    select: staffSelect,
    orderBy: [{ firstName: "asc" }, { lastName: "asc" }],
  });
}

export async function personFor(tx: TalentTransaction, workspace: WorkspaceContext, resource: TalentResource, employeeId: string, action = "read") {
  const person = await tx.employee.findFirst({
    where: { AND: [moduleEmployeeWhere(workspace, resource, action), { id: employeeId }] },
    select: staffSelect,
  });
  ensure(person, "That employee is outside your scope.");
  return person;
}

export async function tenantPerson(tx: TalentTransaction, workspace: WorkspaceContext, employeeId: string) {
  const person = await tx.employee.findFirst({
    where: { tenantId: workspace.tenant.id, id: employeeId },
    select: staffSelect,
  });
  ensure(person, "Select an employee in this workspace.");
  return person;
}

export function manage(workspace: WorkspaceContext, resource: TalentResource) {
  ensure(hasTenantGrant(workspace, resource, "manage"), "You cannot manage this area.");
}

export function audit(tx: TalentTransaction, workspace: WorkspaceContext, entityType: string, entityId: string, action: string, summary: string) {
  return tx.auditEvent.create({
    data: { tenantId: workspace.tenant.id, actorId: workspace.user.id, action, entityType, entityId, summary },
  });
}

async function refreshContext(tx: TalentTransaction, context: WorkspaceContext, resource: TalentResource) {
  const member = await tx.membership.findFirst({
    where: { id: context.membership.id, tenantId: context.tenant.id, userId: context.user.id, ...workspaceAccessWhere },
    select: { id: true, employeeId: true, role: { select: { id: true, key: true, name: true, grants: { select: { resource: true, action: true, scope: true } } } } },
  });
  ensure(member, "Your workspace access changed. Reload and try again.");
  const refreshed = { ...context, membership: member };
  ensure(can(refreshed, resource, "read"), "Your workspace access changed. Reload and try again.");
  return refreshed;
}

export async function serializable<T>(run: (tx: TalentTransaction) => Promise<T>) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await db.$transaction(run, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    } catch (error) {
      if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== "P2034" || attempt >= 2) throw error;
    }
  }
}

export function inputError(error: unknown) {
  if (error instanceof TalentInputError) return error.message;
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === "P2002") return "A record with those details already exists.";
    if (error.code === "P2034") return "The record changed. Reload and try again.";
  }
  throw error;
}

export async function talentAction(
  slug: string,
  resource: TalentResource,
  path: string,
  operation: (tx: TalentTransaction, workspace: WorkspaceContext) => Promise<string>,
  extraPaths: string[] = [],
  returnQuery?: URLSearchParams,
) {
  const { workspace } = await talentContext(slug, resource);
  const query = new URLSearchParams(returnQuery);
  let result: string;
  try {
    result = await serializable(async (tx) => operation(tx, await refreshContext(tx, workspace, resource)));
  } catch (error) {
    query.set("error", inputError(error));
    redirect(`${path}?${query}`);
  }
  revalidatePath(path);
  for (const route of extraPaths) revalidatePath(route);
  query.set("notice", result);
  redirect(`${path}?${query}`);
}
