import { ModuleCard, ModuleFeedback, ModuleHeader, type ModuleQuery } from "@/components/module-ui";
import { hasTenantGrant } from "@/lib/access";
import { db } from "@/lib/db";
import { notFound } from "next/navigation";
import { employeeDate } from "@/lib/presentation";
import { changeConnection, createConnection } from "@/modules/services/integration-actions";
import { connectorKey } from "@/modules/services/integration-security";
import { servicePage } from "@/modules/services/shared";

export const metadata = { title: "Integrations" };

export default async function Integrations({ params, searchParams }: { params: Promise<{ workspaceSlug: string }>; searchParams: ModuleQuery }) {
  const { workspaceSlug } = await params;
  const workspace = await servicePage(workspaceSlug, "integrations");
  if (!hasTenantGrant(workspace, "integrations", "manage")) notFound();
  const configured = (process.env.PEOPLE_NEXA_WEBHOOK_KEY?.length ?? 0) >= 32;
  const connections = await db.integrationConnection.findMany({
    where: { tenantId: workspace.tenant.id },
    include: { events: { select: { id: true, externalId: true, eventType: true, receivedAt: true }, take: 8, orderBy: { receivedAt: "desc" } } },
    orderBy: { createdAt: "desc" },
    take: 30,
  });
  return <div className="page-stack">
    <ModuleHeader title="Integrations" description="Receive and track signed webhook events for your workspace." />
    <ModuleFeedback query={searchParams} />
    <ModuleCard title="Signed webhook connections">
      {configured ? <form className="module-inline" action={createConnection.bind(null, workspaceSlug)}>
        <label className="field">Connection name<input name="name" required maxLength={110} /></label>
        <button className="button button-primary">Create connection</button>
      </form> : <p className="muted">Set <code>PEOPLE_NEXA_WEBHOOK_KEY</code> to enable webhook connections.</p>}
    </ModuleCard>
    {connections.map((connection) => <ModuleCard key={connection.id} title={connection.name}>
      <p>{connection.active ? "Active" : "Disabled"}</p>
      <p className="module-note">Endpoint <code>/api/integrations/{connection.id}</code></p>
      <details><summary>Signing instructions</summary>
        <p className="module-note">Use HMAC-SHA256 over the Unix timestamp, a period, and the raw JSON body. Send the timestamp as <code>X-Nexa-Timestamp</code> and the hex digest as <code>X-Nexa-Signature</code>. The JSON event must include an <code>eventId</code> and <code>type</code>.</p>
        <p className="module-note">Use the <code>attendance.punch</code> type to record a device punch. Include <code>employeeNumber</code>, <code>kind</code> (IN or OUT), and <code>occurredAt</code> as a UTC ISO timestamp. Submit punches in time order.</p>
        <p className="module-note">Signing key <code>{connectorKey(connection.secretSeed, connection.id) ?? "Unavailable"}</code></p>
      </details>
      <form className="form-actions" action={changeConnection.bind(null, workspaceSlug)}>
        <input type="hidden" name="id" value={connection.id} />
        <button className="button button-secondary" name="command" value={connection.active ? "disable" : "enable"}>{connection.active ? "Disable" : "Enable"}</button>
        <button className="button button-secondary" name="command" value="rotate">Rotate signing key</button>
      </form>
      {connection.events.length ? <ul className="activity-list">{connection.events.map((event) =>
        <li key={event.id}><span><strong>{event.eventType}</strong> · {event.externalId}</span><span className="muted">{employeeDate(event.receivedAt)}</span></li>,
      )}</ul> : <p className="muted">No events have been received.</p>}
    </ModuleCard>)}
  </div>;
}
