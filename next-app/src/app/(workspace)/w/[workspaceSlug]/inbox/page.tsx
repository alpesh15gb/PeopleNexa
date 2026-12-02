import { ChevronRight } from "lucide-react";
import Link from "next/link";
import { ModuleCard, ModuleHeader } from "@/components/module-ui";
import { requireWorkspace } from "@/lib/auth";
import { workspaceHomeTitle } from "@/lib/workspace-navigation";
import { workspaceInbox, type InboxEntry } from "@/modules/inbox";
import styles from "./inbox.module.css";

export const metadata = { title: "Inbox" };

function InboxGroup({ title, entries }: { title: string; entries: InboxEntry[] }) {
  if (!entries.length) return null;
  return <ModuleCard title={title}><ul className={styles.list}>
    {entries.map((entry) => <li key={entry.href}>
      <Link className={styles.item} href={entry.href}>
        <span>{entry.label}</span>
        <span className="badge badge-active">{entry.count}<span className={styles.srOnly}> pending</span></span>
        <ChevronRight aria-hidden="true" size={18} />
      </Link>
    </li>)}
  </ul></ModuleCard>;
}

export default async function Inbox({ params }: { params: Promise<{ workspaceSlug: string }> }) {
  const workspace = await requireWorkspace((await params).workspaceSlug);
  const entries = await workspaceInbox(workspace);
  const reviews = entries.filter(({ kind }) => kind === "review");
  return <div className="page-stack">
    <ModuleHeader title="Inbox" description={reviews.length ? "Review team submissions and open your assigned tasks." : "Open the tasks assigned to you."} />
    <InboxGroup title="Needs my review" entries={reviews} />
    <InboxGroup title="Your tasks" entries={entries.filter(({ kind }) => kind === "task")} />
    {entries.length === 0 && <ModuleCard title="You’re caught up">
      <Link className="button button-secondary" href={`/w/${workspace.tenant.slug}/home`}>Back to {workspaceHomeTitle(workspace)}</Link>
    </ModuleCard>}
  </div>;
}
