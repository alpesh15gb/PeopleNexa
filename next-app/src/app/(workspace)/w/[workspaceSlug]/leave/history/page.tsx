import type { Metadata } from "next";
import Link from "next/link";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { moduleEmployeeWhere } from "@/lib/module-access";
import { canManage, getModule } from "@/modules/workforce/common";
import { Empty, Field, WorkforceHeader } from "@/modules/workforce/view";

export const metadata: Metadata = { title: "Leave balance history" };

const pageSize = 50;
const days = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 6 });

function object(value: Prisma.JsonValue): Prisma.JsonObject {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value : {};
}

function balance(value: Prisma.JsonValue | undefined) {
  return typeof value === "number" && Number.isFinite(value) ? days.format(value) : "—";
}

export default async function LeaveBalanceHistoryPage({ params, searchParams }: {
  params: Promise<{ workspaceSlug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ workspaceSlug }, query] = await Promise.all([params, searchParams]);
  const context = await getModule(workspaceSlug, "leave");
  const { id: tenantId, slug } = context.tenant;
  const base = `/w/${slug}/leave`;
  const history = `${base}/history`;
  const requestedMonth = query.month;
  const month = typeof requestedMonth === "string" && /^\d{4}-(?:0[1-9]|1[0-2])$/.test(requestedMonth) ? requestedMonth : "";
  const requestedPage = typeof query.page === "string" && /^\d+$/.test(query.page) ? Number(query.page) : 1;
  const employeeScope = canManage(context, "leave") ? { tenantId } : moduleEmployeeWhere(context, "leave");
  const where = {
    tenantId, kind: "leaveBalanceEntry", period: month || undefined, employee: { is: employeeScope },
  } satisfies Prisma.LegacyOperationWhereInput;
  const total = await db.legacyOperation.count({ where });
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const page = Number.isSafeInteger(requestedPage) ? Math.max(1, Math.min(requestedPage, pages)) : 1;
  const records = await db.legacyOperation.findMany({
    where,
    select: {
      sourceId: true, period: true, payload: true,
      employee: { select: { firstName: true, lastName: true, employeeNumber: true } },
    },
    orderBy: [{ period: { sort: "desc", nulls: "last" } }, { sourceId: "desc" }],
    skip: (page - 1) * pageSize, take: pageSize,
  });

  function pageLink(number: number) {
    const params = new URLSearchParams({ page: String(number) });
    if (month) params.set("month", month);
    return `${history}?${params}`;
  }

  return <div className="page-stack">
    <WorkforceHeader area="Time off" title="Leave balance history"
      description="Review imported balances in days, as recorded at the end of each period."
      links={[{ label: "Back to leave", href: base }]} />
    <section className="card" aria-label="Imported leave balances">
      <form action={history} className="filter-bar">
        <Field label="Month"><input type="month" name="month" defaultValue={month} /></Field>
        <button type="submit" className="button button-secondary">Apply filter</button>
        {month && <Link href={history} className="button button-secondary">Clear filter</Link>}
      </form>
      {records.length ? <>
        <div className="table-wrap"><table className="data-table">
          <thead><tr><th scope="col">Employee</th><th scope="col">Period</th><th scope="col">Leave type</th>
            <th scope="col">Opening</th><th scope="col">Worked</th><th scope="col">Credited</th>
            <th scope="col">Taken</th><th scope="col">Available</th></tr></thead>
          <tbody>{records.map(({ sourceId, period, employee, payload }) => {
            const data = object(payload);
            return <tr key={sourceId}>
              <th scope="row">{employee && <>
                {employee.firstName} {employee.lastName}<br /><small>{employee.employeeNumber}</small>
              </>}</th>
              <td>{period ?? "—"}</td><td>{typeof data.leaveTypeName === "string" ? data.leaveTypeName : "—"}</td>
              <td>{balance(data.openingBalance)}</td><td>{balance(data.workedDays)}</td>
              <td>{balance(data.credited)}</td><td>{balance(data.availed)}</td><td>{balance(data.available)}</td>
            </tr>;
          })}</tbody>
        </table></div>
        {pages > 1 && <nav className="pagination" aria-label="Leave balance pages">
          {page > 1 && <Link href={pageLink(page - 1)} className="button button-secondary">Previous</Link>}
          <span>Page {page} of {pages}</span>
          {page < pages && <Link href={pageLink(page + 1)} className="button button-secondary">Next</Link>}
        </nav>}
      </> : <Empty>No imported leave balances in your scope.</Empty>}
    </section>
  </div>;
}
