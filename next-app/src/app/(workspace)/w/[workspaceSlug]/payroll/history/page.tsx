import type { Metadata } from "next";
import { db } from "@/lib/db";
import { payrollWorkspace } from "@/modules/payroll/shared";
import { Empty, WorkforceHeader } from "@/modules/workforce/view";

export const metadata: Metadata = { title: "Payroll history" };

type LegacyRun = {
  sourceId: string;
  period: string | null;
  locationName: string | null;
  status: string | null;
  memberCount: string | null;
  confirmedCount: string | null;
  settlementAmount: string | null;
  finalizedAt: string | null;
  settlementDate: string | null;
};

const statusLabels = new Map([
  ["draft", "Draft"], ["reviewed", "Reviewed"], ["approved", "Approved"], ["finalized", "Finalized"],
  ["paid", "Paid"], ["cancelled", "Cancelled"], ["reversed", "Reversed"],
]);
const dateFormat = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeZone: "Asia/Kolkata" });
const amountFormat = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" });

function displayDate(value: string | null) {
  if (!value) return "—";
  const timestamp = Date.parse(value.endsWith("Z") || /[+-]\d\d:\d\d$/.test(value) ? value : `${value}Z`);
  return Number.isFinite(timestamp) ? dateFormat.format(timestamp) : "—";
}

export default async function PayrollHistoryPage({ params }: { params: Promise<{ workspaceSlug: string }> }) {
  const { workspaceSlug } = await params;
  const { tenant } = await payrollWorkspace(workspaceSlug);
  const runs = await db.$queryRaw<LegacyRun[]>`
    SELECT "sourceId", period,
      payload ->> 'locationName' AS "locationName",
      payload ->> 'status' AS status,
      payload ->> 'memberCount' AS "memberCount",
      payload ->> 'paymentConfirmedCount' AS "confirmedCount",
      payload ->> 'paymentConfirmedNet' AS "settlementAmount",
      payload ->> 'finalizedAt' AS "finalizedAt",
      payload ->> 'settlementDate' AS "settlementDate"
    FROM "LegacyOperation"
    WHERE "tenantId" = ${tenant.id}::uuid AND kind = 'payrollRun'
    ORDER BY period DESC NULLS LAST, "sourceId" DESC
  `;
  return <div className="page-stack">
    <WorkforceHeader area="Finance" title="Payroll history"
      description="Review imported payroll runs and recorded settlements."
      links={[{ label: "Back to payroll", href: `/w/${tenant.slug}/payroll` }]} />
    <section className="card" aria-label="Imported payroll runs">
      {runs.length ? <div className="table-wrap"><table className="data-table">
        <thead><tr><th scope="col">Month</th><th scope="col">Location</th><th scope="col">Status</th>
          <th scope="col">Employees</th><th scope="col">Payments confirmed</th><th scope="col">Settled amount</th>
          <th scope="col">Finalized</th><th scope="col">Settled</th></tr></thead>
        <tbody>{runs.map((run) => <tr key={run.sourceId}>
          <th scope="row">{run.period ?? "—"}</th><td>{run.locationName ?? "—"}</td>
          <td><span className="badge">{statusLabels.get(run.status ?? "") ?? (run.status || "—")}</span></td>
          <td>{run.memberCount ?? "—"}</td><td>{run.confirmedCount ?? "—"}</td>
          <td>{run.settlementAmount && Number.isFinite(Number(run.settlementAmount))
            ? amountFormat.format(Number(run.settlementAmount)) : "—"}</td>
          <td>{displayDate(run.finalizedAt)}</td><td>{displayDate(run.settlementDate)}</td>
        </tr>)}</tbody>
      </table></div> : <Empty>No payroll runs have been imported.</Empty>}
    </section>
  </div>;
}
