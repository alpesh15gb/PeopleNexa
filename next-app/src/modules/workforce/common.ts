import "server-only";
import { Prisma } from "@prisma/client";
import { refresh, revalidatePath } from "next/cache";
import { notFound } from "next/navigation";
import { assignedLocationScope, can, hasTenantGrant, workspaceAccessWhere, workspaceMembershipSelect, type WorkspaceContext } from "@/lib/access";
import { requireWorkspace } from "@/lib/auth";
import { db } from "@/lib/db";
import { moduleEmployeeWhere } from "@/lib/module-access";
import { parseDay } from "./calendar";

export { dayMs, isoDate, parseDay, plusDays, weekChoices, weekRangeLabel, weekStart } from "./calendar";

export type WorkforceModule = "leave" | "requests" | "time" | "attendance" | "roster";
export type FormResult = { error?: string; message?: string };
export type Tx = Prisma.TransactionClient;
export const staffSelect = {
  id: true, firstName: true, lastName: true, managerId: true, status: true,
  legacyAssignment: { select: { effectiveLocationSourceId: true, branchSourceId: true, loginOnly: true, scopeRevokedAt: true } },
} satisfies Prisma.EmployeeSelect;
export type StaffMember = Prisma.EmployeeGetPayload<{ select: typeof staffSelect }>;

export class WorkflowError extends Error {}

export function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new WorkflowError(message);
}

export function field(form: FormData, name: string) {
  const value = form.get(name);
  return typeof value === "string" ? value.trim() : "";
}

export function bounded(form: FormData, name: string, label: string, length: number, required = true) {
  const value = field(form, name);
  check((!required || value) && value.length <= length, `Enter ${label} using up to ${length} characters.`);
  return value;
}

export function numeric(form: FormData, name: string, label: string, min: number, max: number) {
  const value = field(form, name);
  const number = Number(value);
  check(value && Number.isInteger(number) && number >= min && number <= max, `Enter ${label} between ${min} and ${max}.`);
  return number;
}

export function isUuid(value: string) {
  return /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i.test(value);
}

export function recordId(form: FormData, name = "id") {
  const value = field(form, name);
  check(isUuid(value), "Select a valid record in this workspace.");
  return value;
}

export function dayField(form: FormData, name: string, label: string) {
  const date = parseDay(field(form, name));
  check(date, `Choose a valid ${label}.`);
  return date;
}

export function periodStart(form: FormData) {
  const date = dayField(form, "weekStart", "week start");
  check(date.getUTCDay() === 1, "Choose a Monday as the week start.");
  return date;
}

export function displayDay(date: Date) {
  return new Intl.DateTimeFormat("en", { dateStyle: "medium", timeZone: "UTC" }).format(date);
}

export function displayInstant(date: Date) {
  return new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" }).format(date);
}

export function displayMinutes(minutes: number) {
  return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, "0")}m`;
}

export function personName(person: StaffMember | undefined) {
  return person ? `${person.firstName} ${person.lastName}` : "Employee";
}

export function canManage(context: WorkspaceContext, module: WorkforceModule) {
  return hasTenantGrant(context, module, "manage");
}

export function canSubmit(context: WorkspaceContext, module: WorkforceModule) {
  return Boolean(context.membership.employeeId && !context.membership.employee?.legacyAssignment?.loginOnly
    && (canReadSelf(context, module) || canManage(context, module)));
}

function canReadSelf(context: WorkspaceContext, module: WorkforceModule) {
  return context.membership.role.grants.some((grant) =>
    grant.resource === module && grant.action === "read" && (grant.scope === "SELF" || grant.scope === "ALL"),
  );
}

export function canReview(context: WorkspaceContext, module: WorkforceModule, person: StaffMember | undefined) {
  if (!person || person.id === context.membership.employeeId) return false;
  if (canManage(context, module) || hasTenantGrant(context, module, "approve")) return true;
  if (context.membership.employeeId && person.managerId === context.membership.employeeId &&
    context.membership.role.grants.some((grant) => grant.resource === module && grant.action === "approve" && grant.scope === "DIRECT_REPORTS")) {
    return true;
  }
  const location = assignedLocationScope(context, module, "approve");
  return module === "attendance" && Boolean(location && person.status === "ACTIVE" &&
    person.legacyAssignment?.branchSourceId && !person.legacyAssignment.loginOnly && !person.legacyAssignment.scopeRevokedAt &&
    person.legacyAssignment.effectiveLocationSourceId === location);
}

export async function getModule(slug: string, module: WorkforceModule) {
  const context = await requireWorkspace(slug);
  if (!can(context, module, "read") && !canManage(context, module)) notFound();
  return context;
}

export async function readStaff(context: WorkspaceContext, module: WorkforceModule) {
  return db.employee.findMany({
    where: canManage(context, module) ? { tenantId: context.tenant.id } : moduleEmployeeWhere(context, module),
    orderBy: [{ firstName: "asc" }, { lastName: "asc" }, { id: "asc" }],
    select: staffSelect,
  });
}

export async function requiredPerson(tx: Tx, context: WorkspaceContext, employeeId: string) {
  const person = await tx.employee.findFirst({ where: { id: employeeId, tenantId: context.tenant.id }, select: staffSelect });
  check(person, "Employee record unavailable.");
  return person;
}

export function ownEmployee(context: WorkspaceContext, module: WorkforceModule) {
  check(canSubmit(context, module) && context.membership.employeeId, "This action requires an employee profile and workspace access.");
  return context.membership.employeeId;
}

export function audit(tx: Tx, context: WorkspaceContext, entityType: string, entityId: string, action: string, summary: string) {
  return tx.auditEvent.create({ data: { tenantId: context.tenant.id, actorId: context.user.id, entityType, entityId, action, summary } });
}

export async function runCommand(
  slug: string,
  module: WorkforceModule,
  callback: (tx: Tx, context: WorkspaceContext) => Promise<string>,
  detailId?: string,
): Promise<FormResult> {
  const session = await getModule(slug, module);
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const message = await db.$transaction(async (tx) => {
        const membership = await tx.membership.findFirst({
          where: { id: session.membership.id, tenantId: session.tenant.id, userId: session.user.id, ...workspaceAccessWhere },
          select: workspaceMembershipSelect,
        });
        check(membership, "Your workspace access changed. Reload and try again.");
        const context = { ...session, membership } satisfies WorkspaceContext;
        check(can(context, module, "read") || canManage(context, module), "Your module access changed. Reload and try again.");
        return callback(tx, context);
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
      const modulePath = `/w/${slug}/${module}`;
      revalidatePath(modulePath);
      if (detailId) revalidatePath(`${modulePath}/${detailId}`);
      revalidatePath(`/w/${slug}/home`);
      revalidatePath(`/w/${slug}/inbox`);
      refresh();
      return { message };
    } catch (error) {
      if (error instanceof WorkflowError) return { error: error.message };
      if (error instanceof Prisma.PrismaClientKnownRequestError) {
        if (error.code === "P2034") continue;
        if (error.code === "P2002") return { error: "A record with these details already exists." };
      }
      throw error;
    }
  }
  return { error: "The record changed while you were working. Try again." };
}
