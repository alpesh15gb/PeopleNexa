import Link from "next/link";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { moduleEmployeeWhere } from "@/lib/module-access";
import { canManage, displayDay, displayMinutes, getModule, isUuid, isoDate, parseDay } from "@/modules/workforce/common";
import { Empty, Field, WorkforceHeader } from "@/modules/workforce/view";

const pageSize = 50;
const punchTime = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});
const monthName = new Intl.DateTimeFormat("en-IN", { timeZone: "UTC", month: "long", year: "numeric" });
const attendanceStatuses = new Map([
  ["present", { label: "Present", tone: " badge-active" }],
  ["late", { label: "Late", tone: " badge-on-leave" }],
  ["permission", { label: "Permission", tone: "" }],
  ["absent", { label: "Absent", tone: "" }],
  ["half_day", { label: "Half day", tone: "" }],
]);

const employeeSelect = { id: true, firstName: true, lastName: true, employeeNumber: true } as const;

function PunchTime({ value }: { value: Date | null }) {
  return value ? <time dateTime={value.toISOString()}>{punchTime.format(value)}</time> : <span aria-label="No recorded punch">—</span>;
}

export default async function AttendanceHistoryPage({ params, searchParams }: {
  params: Promise<{ workspaceSlug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ workspaceSlug }, query] = await Promise.all([params, searchParams]);
  const context = await getModule(workspaceSlug, "attendance");
  const { id: tenantId, slug } = context.tenant;
  const attendancePath = `/w/${slug}/attendance`;
  const historyPath = `${attendancePath}/history`;
  const employeeScope = canManage(context, "attendance") ? { tenantId } : moduleEmployeeWhere(context, "attendance");
  const requestedEmployee = typeof query.employee === "string" ? query.employee : "";
  const employeeId = isUuid(requestedEmployee) ? requestedEmployee.toLowerCase() : "";
  const employeeFilterInvalid = Array.isArray(query.employee) || Boolean(requestedEmployee && !employeeId);
  const selectedMonth = typeof query.month === "string" ? parseDay(`${query.month}-01`) : null;
  const requestedPage = typeof query.page === "string" && /^\d+$/.test(query.page) ? Number(query.page) : 1;

  const scope: Prisma.LegacyAttendanceDayWhereInput = {
    tenantId,
    withdrawnAt: null,
    employee: { is: employeeScope },
    employeeId: employeeFilterInvalid ? { in: [] } : employeeId || undefined,
  };
  const [staff, latest] = await Promise.all([
    db.employee.findMany({
      where: employeeScope,
      select: employeeSelect,
      orderBy: [{ lastName: "asc" }, { firstName: "asc" }, { id: "asc" }],
    }),
    selectedMonth ? null : db.legacyAttendanceDay.findFirst({ where: scope, select: { date: true }, orderBy: { date: "desc" } }),
  ]);
  const employeeAvailable = !employeeFilterInvalid && (!employeeId || staff.some((person) => person.id === employeeId));
  const month = selectedMonth ?? (latest ? parseDay(`${isoDate(latest.date).slice(0, 7)}-01`) : null);
  const monthKey = month ? isoDate(month).slice(0, 7) : "";
  const where = month && employeeAvailable ? {
    ...scope,
    date: { gte: month, lt: new Date(Date.UTC(month.getUTCFullYear(), month.getUTCMonth() + 1, 1)) },
  } : null;
  const total = where ? await db.legacyAttendanceDay.count({ where }) : 0;
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const page = Number.isSafeInteger(requestedPage) ? Math.max(1, Math.min(requestedPage, pageCount)) : 1;
  const rows = where && total ? await db.legacyAttendanceDay.findMany({
    where,
    select: {
      id: true, date: true, clockIn: true, clockOut: true, workedMinutes: true,
      status: true, finalized: true, reviewStatus: true, employee: { select: employeeSelect },
    },
    orderBy: [{ date: "desc" }, { id: "desc" }],
    skip: (page - 1) * pageSize,
    take: pageSize,
  }) : [];

  function pageHref(nextPage: number) {
    const filters = new URLSearchParams({ month: monthKey, page: String(nextPage) });
    if (employeeId) filters.set("employee", employeeId);
    return `${historyPath}?${filters}`;
  }

  const employeeSelection = employeeAvailable ? employeeId : "unavailable";

  return (
    <div className="page-stack">
      <WorkforceHeader
        area="Workforce"
        title="Attendance history"
        description="View daily attendance from the existing attendance system. Punch times use India Standard Time (IST)."
        links={[{ label: "Back to attendance", href: attendancePath }]}
      />
      <section className="card" aria-label="Imported attendance">
        <form key={`${monthKey}/${employeeSelection}`} action={historyPath} className="filter-bar">
          <Field label="Month">
            <input name="month" type="month" defaultValue={monthKey} />
          </Field>
          <Field label="Employee">
            <select name="employee" defaultValue={employeeSelection}>
              <option value="">All employees in scope</option>
              {!employeeAvailable && <option value="unavailable" disabled>Unavailable employee</option>}
              {staff.map((person) => <option key={person.id} value={person.id}>
                {person.firstName} {person.lastName} ({person.employeeNumber})
              </option>)}
            </select>
          </Field>
          <button type="submit" className="button button-secondary">Apply filters</button>
          {(selectedMonth || employeeId || employeeFilterInvalid) && (
            <Link className="button button-secondary" href={historyPath}>Clear filters</Link>
          )}
        </form>
        {rows.length ? (
          <>
            <div className="table-wrap">
              <table className="data-table">
                <caption className="sr-only">Daily attendance records</caption>
                <thead><tr>
                  <th scope="col">Work date</th>
                  <th scope="col">Employee</th>
                  <th scope="col">Punch in</th>
                  <th scope="col">Punch out</th>
                  <th scope="col">Punch span</th>
                  <th scope="col">Attendance</th>
                  <th scope="col">Finalization</th>
                  <th scope="col">Review flag</th>
                </tr></thead>
                <tbody>{rows.map((row) => {
                  const status = attendanceStatuses.get(row.status);
                  const review = row.reviewStatus?.trim();
                  return <tr key={row.id}>
                    <td><time dateTime={isoDate(row.date)}>{displayDay(row.date)}</time></td>
                    <td>{row.employee.firstName} {row.employee.lastName}<span className="cell-meta muted">{row.employee.employeeNumber}</span></td>
                    <td><PunchTime value={row.clockIn} /></td>
                    <td><PunchTime value={row.clockOut} /></td>
                    <td>{row.workedMinutes === null ? "—" : displayMinutes(row.workedMinutes)}</td>
                    <td><span className={`badge${status?.tone ?? ""}`}>{status?.label ?? "Unknown"}</span></td>
                    <td><span className={`badge${row.finalized ? " badge-active" : ""}`}>{row.finalized ? "Finalized" : "Unfinalized"}</span></td>
                    <td>{review ? <span className="badge badge-on-leave">{review === "missed_punch" ? "Missing punch" : "Needs review"}</span> : "—"}</td>
                  </tr>;
                })}</tbody>
              </table>
            </div>
            <footer className="table-footer">
              <p className="muted">Showing {(page - 1) * pageSize + 1}–{(page - 1) * pageSize + rows.length} of {total} records</p>
              <nav className="pagination" aria-label="Attendance history pages">
                {page > 1 && <Link className="button button-secondary" href={pageHref(page - 1)}>Previous</Link>}
                <span aria-current="page">Page {page} of {pageCount}</span>
                {page < pageCount && <Link className="button button-secondary" href={pageHref(page + 1)}>Next</Link>}
              </nav>
            </footer>
          </>
        ) : !employeeAvailable ? (
          <Empty>Choose another employee. This selection is unavailable.</Empty>
        ) : month ? (
          <Empty>No attendance records for {monthName.format(month)}. Choose another month or clear filters.</Empty>
        ) : (
          <Empty>There are no imported attendance records for {employeeId ? "this employee" : "employees you can view"}.</Empty>
        )}
      </section>
    </div>
  );
}
