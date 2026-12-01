import type { Prisma } from "@prisma/client";
import { scopedEmployeeWhere, type WorkspaceContext } from "@/lib/access";

export function moduleEmployeeWhere(
  workspace: WorkspaceContext,
  resource: string,
  action = "read",
): Prisma.EmployeeWhereInput {
  return scopedEmployeeWhere(workspace, resource, action);
}
