import Link from "next/link";
import { ModuleCard, ModuleHeader } from "@/components/module-ui";
import { requireWorkspace } from "@/lib/auth";
import { workspaceInbox } from "@/modules/inbox";

export const metadata = { title: "Inbox" };

export default async function Inbox({ params }: { params: Promise<{ workspaceSlug: string }> }) {
  const workspace = await requireWorkspace((await params).workspaceSlug);
  const entries = await workspaceInbox(workspace);
  return <div className="page-stack">
    <ModuleHeader title="Inbox" description="Open the tasks and review queues assigned to you." />
    <ModuleCard title="Pending work">
      {entries.length ? <ul className="activity-list">{entries.map((entry) => <li key={entry.href}>
        <Link href={entry.href}>{entry.label}</Link><span className="badge badge-active">{entry.count}</span>
      </li>)}</ul> : <p className="muted">You're caught up.</p>}
    </ModuleCard>
  </div>;
}
