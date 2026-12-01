import { EmployeeStatus } from "@prisma/client";
import { employeeWhere, hasTenantGrant, type WorkspaceContext } from "@/lib/access";
import { db } from "@/lib/db";
import { entryKey } from "@/modules/identity/organization";

export async function managerChoices(context: WorkspaceContext, excludeId?: string, currentManagerId?: string | null) {
  if (!hasTenantGrant(context, "employee", "write") || !hasTenantGrant(context, "employee", "read")) return;

  const employees = await db.employee.findMany({
    where: {
      AND: [
        employeeWhere(context),
        {
          id: excludeId ? { not: excludeId } : undefined,
          OR: [
            { status: { not: EmployeeStatus.INACTIVE } },
            ...(currentManagerId ? [{ id: currentManagerId }] : []),
          ],
        },
      ],
    },
    select: { id: true, firstName: true, lastName: true, status: true },
    orderBy: [{ lastName: "asc" }, { firstName: "asc" }, { id: "asc" }],
  });
  return employees.map(({ id, firstName, lastName, status }) => ({
    id,
    name: `${firstName} ${lastName}${status === EmployeeStatus.INACTIVE ? " (inactive)" : ""}`,
  }));
}

export type EmployeeReferenceChoices = Record<"department" | "location" | "jobTitle", string[]>;

export async function employeeReferenceChoices(context: WorkspaceContext): Promise<EmployeeReferenceChoices> {
  const scope = { AND: [employeeWhere(context), { status: { not: EmployeeStatus.INACTIVE } }] };
  const [catalog, departments, locations, jobTitles] = await Promise.all([
    db.organizationEntry.findMany({
      where: { tenantId: context.tenant.id },
      select: { kind: true, name: true, normalizedName: true, archivedAt: true },
    }),
    db.employee.findMany({ where: scope, distinct: ["department"], select: { department: true } }),
    db.employee.findMany({ where: scope, distinct: ["location"], select: { location: true } }),
    db.employee.findMany({ where: scope, distinct: ["jobTitle"], select: { jobTitle: true } }),
  ]);

  function suggestions(kind: "DEPARTMENT" | "LOCATION" | "JOB_TITLE", legacyNames: string[]) {
    const configured = new Map(catalog.filter((entry) => entry.kind === kind).map((entry) => [entry.normalizedName, entry]));
    const active = new Map([...configured].filter(([, entry]) => !entry.archivedAt).map(([key, entry]) => [key, entry.name]));
    for (const name of legacyNames) {
      const key = entryKey(name);
      if (key && !configured.has(key)) active.set(key, name);
    }
    return [...active.values()].sort((first, second) => first.localeCompare(second));
  }

  return {
    department: suggestions("DEPARTMENT", departments.map(({ department }) => department)),
    location: suggestions("LOCATION", locations.map(({ location }) => location)),
    jobTitle: suggestions("JOB_TITLE", jobTitles.map(({ jobTitle }) => jobTitle)),
  };
}
