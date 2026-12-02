import "server-only";

import { can, type WorkspaceContext } from "@/lib/access";
import { db } from "@/lib/db";
import { moduleEmployeeWhere } from "@/lib/module-access";

export async function goalReviewerIds(workspace: WorkspaceContext) {
  if (!can(workspace, "goals", "read") || !can(workspace, "goals", "approve")) return null;
  const self = workspace.membership.employeeId;
  const employees = await db.employee.findMany({
    where: {
      id: self ? { not: self } : undefined,
      AND: [moduleEmployeeWhere(workspace, "goals"), moduleEmployeeWhere(workspace, "goals", "approve")],
    },
    select: { id: true },
  });
  return employees.map(({ id }) => id);
}
