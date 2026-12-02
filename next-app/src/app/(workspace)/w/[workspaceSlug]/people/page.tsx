import { redirect } from "next/navigation";
import { seesOnlyOwnRecord } from "@/lib/workspace-navigation";
import { BriefcaseBusiness, MapPin, Network, Search, SlidersHorizontal, UserRoundPlus, UsersRound } from "lucide-react";
import Link from "next/link";
import type { Prisma } from "@prisma/client";
import { can, employeeWhere, hasTenantGrant } from "@/lib/access";
import { requireWorkspace } from "@/lib/auth";
import { db } from "@/lib/db";
import { directoryEmployee, employeeStatuses, statusNames } from "@/modules/people/employee";
import { directoryFilters, directoryHref, directoryQuery, employeeHref } from "./directory-context";

const pageSize = 10;

const orderings = {
  name: [{ firstName: "asc" }, { lastName: "asc" }, { id: "asc" }],
  "name-desc": [{ firstName: "desc" }, { lastName: "desc" }, { id: "desc" }],
  recent: [{ createdAt: "desc" }, { id: "asc" }],
} satisfies Record<ReturnType<typeof directoryFilters>["sort"], Prisma.EmployeeOrderByWithRelationInput[]>;

type SearchParams = Record<string, string | string[] | undefined>;

export default async function PeoplePage({
  params,
  searchParams,
}: {
  params: Promise<{ workspaceSlug: string }>;
  searchParams: Promise<SearchParams>;
}) {
  const [{ workspaceSlug }, query] = await Promise.all([params, searchParams]);
  const context = await requireWorkspace(workspaceSlug);
  const directoryPath = `/w/${context.tenant.slug}/people`;
  if (seesOnlyOwnRecord(context)) redirect(`/w/${context.tenant.slug}/me`);
  const canAdd = hasTenantGrant(context, "employee", "write");
  const filters = directoryFilters(query);
  const { search, department, location, status, sort } = filters;
  const scope = employeeWhere(context, "read");

  const where: Prisma.EmployeeWhereInput = {
    AND: [
      scope,
      {
        department: department || undefined,
        location: location || undefined,
        status,
        AND: search
          ? search.split(/\s+/).slice(0, 6).map((term) => ({
              OR: [
                { firstName: { contains: term, mode: "insensitive" } },
                { lastName: { contains: term, mode: "insensitive" } },
                { workEmail: { contains: term, mode: "insensitive" } },
                { employeeNumber: { contains: term, mode: "insensitive" } },
                { jobTitle: { contains: term, mode: "insensitive" } },
              ],
            }))
          : undefined,
      },
    ],
  };

  const [total, departments, locations] = await Promise.all([
    db.employee.count({ where }),
    db.employee.findMany({
      where: scope,
      select: { department: true },
      distinct: ["department"],
      orderBy: { department: "asc" },
    }),
    db.employee.findMany({
      where: scope,
      select: { location: true },
      distinct: ["location"],
      orderBy: { location: "asc" },
    }),
  ]);
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(pageCount, filters.page);
  const employees = await db.employee.findMany({
    where,
    orderBy: orderings[sort],
    skip: (page - 1) * pageSize,
    take: pageSize,
    select: directoryEmployee,
  });

  const directory = directoryQuery({ ...filters, page });
  const pageUrl = (nextPage: number) => directoryHref(directoryPath, directoryQuery({ ...filters, page: nextPage }));

  const filtered = Boolean(search || department || location || status);
  const activeFilters = [department, location, status, sort !== "name"].filter(Boolean).length;

  return (
    <div className="page-stack">
      <header className="page-header">
        <div>
          <p className="eyebrow">People</p>
          <h1>Employees</h1>
          <p>Find colleagues, view reporting relationships, and manage employee records.</p>
        </div>
        <div className="header-actions">
          {can(context, "employee", "read") && <Link className="button button-secondary" href={`${directoryPath}/hierarchy`}>
            <Network size={17} aria-hidden="true" /> Company hierarchy
          </Link>}
          {canAdd && <Link className="button button-primary" href={employeeHref(`${directoryPath}/new`, directory)}>
            <UserRoundPlus size={17} aria-hidden="true" /> Add employee
          </Link>}
        </div>
      </header>

      <section className="card" aria-label="Employee directory">
        <form action={directoryPath} className="directory-toolbar">
          <div className="directory-quickbar">
            <label className="field directory-search">
              <span className="sr-only">Search employees</span>
              <input name="q" type="search" placeholder="Name, email, or employee ID" defaultValue={search} />
            </label>
            <button type="submit" className="button button-secondary">
              <Search size={16} aria-hidden="true" /> Search
            </button>
          </div>
          <details className="directory-filters" open={activeFilters > 0}>
            <summary className="directory-filter-toggle button button-secondary">
              <SlidersHorizontal size={16} aria-hidden="true" /> Filters
              {activeFilters > 0 && <span>({activeFilters})</span>}
            </summary>
            <div className="directory-filter-panel filter-bar">
              <label className="field">
                <span>Department</span>
                <select name="department" defaultValue={department}>
                  <option value="">All departments</option>
                  {departments.map((item) => <option key={item.department}>{item.department}</option>)}
                </select>
              </label>
              <label className="field">
                <span>Location</span>
                <select name="location" defaultValue={location}>
                  <option value="">All locations</option>
                  {locations.map((item) => <option key={item.location}>{item.location}</option>)}
                </select>
              </label>
              <label className="field">
                <span>Status</span>
                <select name="status" defaultValue={status ?? ""}>
                  <option value="">All statuses</option>
                  {employeeStatuses.map((item) => <option value={item} key={item}>{statusNames[item]}</option>)}
                </select>
              </label>
              <label className="field">
                <span>Sort by</span>
                <select name="sort" defaultValue={sort}>
                  <option value="name">Name A–Z</option>
                  <option value="name-desc">Name Z–A</option>
                  <option value="recent">Recently added</option>
                </select>
              </label>
              <button type="submit" className="button button-secondary">Apply filters</button>
              {activeFilters > 0 && (
                <Link
                  className="button button-secondary"
                  href={search ? `${directoryPath}?q=${encodeURIComponent(search)}` : directoryPath}
                >
                  Clear filters
                </Link>
              )}
            </div>
          </details>
        </form>

        {employees.length > 0 ? (
          <>
            <div className="table-wrap">
              <table className="data-table">
                <caption className="sr-only">Employees in your directory</caption>
                <thead>
                  <tr>
                    <th scope="col">Employee</th>
                    <th scope="col">Employee ID</th>
                    <th scope="col">Department</th>
                    <th scope="col">Location</th>
                    <th scope="col">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {employees.map((employee) => (
                    <tr key={employee.id}>
                      <td>
                        <Link className="employee-name person-cell" href={employeeHref(`${directoryPath}/${employee.id}`, directory)}>
                          <span className="avatar" aria-hidden="true">
                            {employee.firstName[0]}{employee.lastName[0]}
                          </span>
                          <span>
                            <strong>{employee.firstName} {employee.lastName}</strong>
                            <span className="muted cell-meta">{employee.jobTitle}</span>
                          </span>
                        </Link>
                      </td>
                      <td>{employee.employeeNumber}</td>
                      <td>
                        <span className="cell-with-icon">
                          <BriefcaseBusiness size={14} aria-hidden="true" /> {employee.department}
                        </span>
                      </td>
                      <td>
                        <span className="cell-with-icon">
                          <MapPin size={14} aria-hidden="true" /> {employee.location}
                        </span>
                      </td>
                      <td>
                        <span className={`badge badge-${employee.status.toLowerCase().replaceAll("_", "-")}`}>
                          {statusNames[employee.status]}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <footer className="table-footer">
              <p className="muted">
                Showing {(page - 1) * pageSize + 1}–{(page - 1) * pageSize + employees.length} of {total} employees
              </p>
              <nav className="pagination" aria-label="Employee pages">
                {page > 1 && <Link className="button button-secondary" href={pageUrl(page - 1)}>Previous</Link>}
                <span aria-current="page">Page {page} of {pageCount}</span>
                {page < pageCount && <Link className="button button-secondary" href={pageUrl(page + 1)}>Next</Link>}
              </nav>
            </footer>
          </>
        ) : (
          <div className="empty-state">
            <UsersRound aria-hidden="true" />
            <h2>{filtered ? "No matching employees" : "No employees to show"}</h2>
            <p>{filtered ? "Try changing the search or removing a filter." : "Employees you can view will appear here."}</p>
            {search && <Link className="button button-secondary" href={directoryPath}>Clear search and filters</Link>}
          </div>
        )}
      </section>
    </div>
  );
}
