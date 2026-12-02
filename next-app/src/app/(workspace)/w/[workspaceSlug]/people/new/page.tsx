import Link from "next/link";
import { notFound } from "next/navigation";
import { hasTenantGrant } from "@/lib/access";
import { requireWorkspace } from "@/lib/auth";
import { db } from "@/lib/db";
import { newEmployeeValues } from "@/modules/people/employee";
import { employeeReferenceChoices, managerChoices } from "@/modules/people/queries";
import { saveEmployee } from "../actions";
import { directoryHref, readDirectoryContext } from "../directory-context";
import { EmployeeForm } from "../employee-form";

export default async function NewEmployeePage({ params, searchParams }: {
  params: Promise<{ workspaceSlug: string }>;
  searchParams: Promise<{ directory?: string | string[] }>;
}) {
  const [{ workspaceSlug }, query] = await Promise.all([params, searchParams]);
  const context = await requireWorkspace(workspaceSlug);
  if (!hasTenantGrant(context, "employee", "write")) notFound();

  const directory = readDirectoryContext(query.directory);
  const directoryPath = directoryHref(`/w/${context.tenant.slug}/people`, directory);
  const [managers, references, numbers] = await Promise.all([
    managerChoices(context), employeeReferenceChoices(context),
    db.employee.findMany({ where: { tenantId: context.tenant.id }, select: { employeeNumber: true } }),
  ]);
  // Suggest the next employee ID from the existing pattern (e.g. NS-0110 → NS-0111) so HR doesn't have to look it up.
  const nextNumber = numbers.map(({ employeeNumber }) => /^(.*?)(\d+)$/.exec(employeeNumber))
    .filter((match): match is RegExpExecArray => Boolean(match))
    .sort((a, b) => Number(b[2]) - Number(a[2]) || b[1].localeCompare(a[1]))[0];
  const suggestedNumber = nextNumber ? `${nextNumber[1]}${String(Number(nextNumber[2]) + 1).padStart(nextNumber[2].length, "0")}` : "";

  return (
    <div className="page-stack">
      <header className="page-header">
        <div>
          <Link className="breadcrumb" href={directoryPath}>Employees</Link>
          <h1>Add employee</h1>
          <p>Create an employee record and assign their job and reporting details.</p>
        </div>
      </header>
      <EmployeeForm
        action={saveEmployee.bind(null, context.tenant.slug, null, { directory })}
        initialValues={{ ...newEmployeeValues, employeeNumber: suggestedNumber }}
        managerOptions={managers}
        referenceOptions={references}
        showPrivate={hasTenantGrant(context, "employee", "private")}
        cancelHref={directoryPath}
        submitLabel="Create employee"
      />
    </div>
  );
}
