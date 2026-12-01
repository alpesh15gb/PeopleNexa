import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { hasTenantGrant } from "@/lib/access";
import { requireWorkspace } from "@/lib/auth";
import { db } from "@/lib/db";

export const metadata: Metadata = { title: "Audit log" };

const auditDate = new Intl.DateTimeFormat("en-US", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "UTC",
});

export default async function Audit({ params }: { params: Promise<{ workspaceSlug: string }> }) {
  const { workspaceSlug } = await params;
  const workspace = await requireWorkspace(workspaceSlug);
  if (!hasTenantGrant(workspace, "audit", "read")) notFound();

  const events = await db.auditEvent.findMany({
    where: { tenantId: workspace.tenant.id },
    select: { id: true, action: true, entityType: true, summary: true, createdAt: true, actor: { select: { name: true } } },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: 50,
  });

  return (
    <div className="page-stack">
      <header className="page-header">
        <div><p className="eyebrow">Administration</p><h1>Audit log</h1><p>Recent employee and access changes in this workspace.</p></div>
      </header>
      <section className="card" aria-label="Recent changes">
        {events.length ? (
          <div className="table-wrap">
            <table className="data-table">
              <thead><tr><th scope="col">Change</th><th scope="col">Actor</th><th scope="col">Date and time (UTC)</th></tr></thead>
              <tbody>
                {events.map((event) => (
                  <tr key={event.id}>
                    <td><strong>{event.summary}</strong><br /><small>{event.entityType} · {event.action}</small></td>
                    <td>{event.actor?.name ?? "System"}</td>
                    <td><time dateTime={event.createdAt.toISOString()}>{auditDate.format(event.createdAt)}</time></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <p className="panel-empty">Your workspace has no recorded changes yet.</p>}
      </section>
    </div>
  );
}
