"use server";

import { refresh, revalidatePath } from "next/cache";
import { requireWorkspace } from "@/lib/auth";
import { isPrismaError, serializable } from "@/modules/identity/security";
import type { FormResult } from "@/modules/workforce/common";
import { isRecordId } from "./employee";
import { canEditReporting, currentPeopleContext, reportingManagerError } from "./reporting";

export async function changeReportingManager(
  slug: string, employeeId: string, version: number, _state: FormResult, form: FormData,
): Promise<FormResult> {
  const session = await requireWorkspace(slug);
  if (!canEditReporting(session)) return { error: "You do not have permission to change reporting lines." };
  const requested = form.get("managerId");
  const rawGroup = form.get("reportingGroup");
  if (!isRecordId(employeeId) || !Number.isInteger(version) || typeof requested !== "string") {
    return { error: "Select an employee and a valid reporting line." };
  }
  if (rawGroup !== null && typeof rawGroup !== "string") return { error: "Enter a valid chart group." };
  const group = rawGroup?.trim().replace(/\s+/gu, " ") || null;
  if (group && group.length > 80) return { error: "Use up to 80 characters for the chart group." };
  const managerId = requested || null;
  try {
    const result = await serializable(async (tx) => {
      const actor = await currentPeopleContext(tx, session);
      if (!actor || !canEditReporting(actor)) return { error: "Your access changed. Reload the hierarchy and try again." };
      const tenantId = actor.tenant.id;
      const scope = { tenantId, id: employeeId };
      const employee = await tx.employee.findFirst({ where: scope,
        select: { version: true, managerId: true, reportingGroup: true, firstName: true, lastName: true },
      });
      if (!employee) return { error: "This employee is unavailable in the workspace." };
      if (employee.version !== version) return { error: "This employee changed. Reload the hierarchy before saving." };
      const managerChanged = managerId !== employee.managerId;
      const reportingGroup = managerId ? rawGroup === null && !managerChanged ? employee.reportingGroup : group : null;
      if (!managerChanged && reportingGroup === employee.reportingGroup) return { message: "The reporting line and chart group are already saved." };
      if (managerId && managerChanged) {
        const error = await reportingManagerError(tx, actor, employeeId, managerId);
        if (error) return { error };
      }
      const update = await tx.employee.updateMany({
        where: { ...scope, version }, data: { managerId, reportingGroup, version: { increment: 1 } },
      });
      if (update.count !== 1) return { error: "This employee changed. Reload the hierarchy before saving." };
      const manager = managerId && managerChanged ? await tx.employee.findFirst({ where: { tenantId, id: managerId },
        select: { firstName: true, lastName: true },
      }) : null;
      const name = `${employee.firstName} ${employee.lastName}`;
      await tx.auditEvent.create({ data: {
        tenantId, actorId: actor.user.id, entityType: "Employee", entityId: employeeId,
        action: managerChanged ? "employee.reporting-line-changed" : "employee.reporting-group-changed",
        summary: managerChanged
          ? manager ? `${name} now reports to ${manager.firstName} ${manager.lastName}` : `Moved ${name} to the top level`
          : `Updated the chart group for ${name}`,
      } });
      return { message: managerChanged ? "Reporting line updated." : "Chart group updated.", changed: true, previousManagerId: employee.managerId };
    });
    if (result.changed) {
      const base = `/w/${session.tenant.slug}`;
      for (const path of ["home", "inbox", "people", "people/hierarchy", `people/${employeeId}`]) revalidatePath(`${base}/${path}`);
      for (const id of [result.previousManagerId, managerId]) if (id) revalidatePath(`${base}/people/${id}`);
      refresh();
    }
    return { message: result.message, error: result.error };
  } catch (error) {
    if (isPrismaError(error, "P2034")) return { error: "Another update is in progress. Reload the hierarchy before trying again." };
    throw error;
  }
}
