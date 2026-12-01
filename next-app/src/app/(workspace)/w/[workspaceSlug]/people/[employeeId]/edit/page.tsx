import Link from "next/link";
import { notFound } from "next/navigation";
import { employeeWhere, hasTenantGrant } from "@/lib/access";
import { requireWorkspace } from "@/lib/auth";
import { db } from "@/lib/db";
import { employeeProfile, isRecordId } from "@/modules/people/employee";
import { employeeReferenceChoices, managerChoices } from "@/modules/people/queries";
import { saveEmployee } from "../../actions";
import { employeeHref, profileTab, readDirectoryContext } from "../../directory-context";
import { EmployeeForm } from "../../employee-form";

export default async function EditEmployeePage({
  params,
  searchParams,
}: {
  params: Promise<{ workspaceSlug: string; employeeId: string }>;
  searchParams: Promise<{ tab?: string | string[]; directory?: string | string[] }>;
}) {
  const [{ workspaceSlug, employeeId }, query] = await Promise.all([params, searchParams]);
  const context = await requireWorkspace(workspaceSlug);
  if (!isRecordId(employeeId)) notFound();

  const employee = await db.employee.findFirst({
    where: { id: employeeId, AND: [employeeWhere(context), employeeWhere(context, "write")] },
    select: { ...employeeProfile, membership: { select: { id: true } } },
  });
  if (!employee) notFound();

  const [managers, privateContact, references] = await Promise.all([
    managerChoices(context, employee.id, employee.managerId),
    db.employee.findFirst({
      where: { AND: [{ id: employee.id }, employeeWhere(context, "private")] },
      select: { phone: true, personalEmail: true },
    }),
    employeeReferenceChoices(context),
  ]);
  const directory = readDirectoryContext(query.directory);
  const tab = profileTab(query.tab);
  const profilePath = employeeHref(`/w/${context.tenant.slug}/people/${employee.id}`, directory, tab);
  const statusHint = employee.membership && (hasTenantGrant(context, "role", "manage")
    ? "Inactive suspends workspace access. Active or On leave restores it."
    : "A workspace administrator can change this employee’s workspace access.");

  return (
    <div className="page-stack">
      <header className="page-header">
        <div>
          <Link className="breadcrumb" href={profilePath}>{employee.firstName} {employee.lastName}</Link>
          <h1>Edit employee</h1>
          <p>Update profile, employment, and reporting details.</p>
        </div>
      </header>
      <EmployeeForm
        action={saveEmployee.bind(null, context.tenant.slug, employee.id, { directory, tab })}
        initialValues={{
          employeeNumber: employee.employeeNumber,
          firstName: employee.firstName,
          lastName: employee.lastName,
          workEmail: employee.workEmail ?? "",
          department: employee.department,
          jobTitle: employee.jobTitle,
          location: employee.location,
          managerId: employee.managerId ?? "",
          employmentType: employee.employmentType ?? "",
          status: employee.status,
          startDate: employee.startDate?.toISOString().slice(0, 10) ?? "",
          personalEmail: privateContact?.personalEmail ?? "",
          phone: privateContact?.phone ?? "",
          version: String(employee.version),
        }}
        managerOptions={managers}
        referenceOptions={references}
        showPrivate={Boolean(privateContact)}
        statusHint={statusHint || undefined}
        cancelHref={profilePath}
        submitLabel="Save employee"
      />
    </div>
  );
}
