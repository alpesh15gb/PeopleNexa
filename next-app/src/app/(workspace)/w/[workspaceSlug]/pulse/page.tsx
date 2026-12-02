import Link from "next/link";
import { PulseWorkspace } from "@/modules/talent/pulse-page";
import { ReviewWorkspace } from "@/modules/talent/review-page";
import type { ModuleQuery } from "@/components/module-ui";

export const metadata = { title: "Performance Pulse" };

export default async function Pulse({ params, searchParams }: { params: Promise<{ workspaceSlug: string }>; searchParams: ModuleQuery }) {
  const [{ workspaceSlug }, query] = await Promise.all([params, searchParams]);
  if (query.view === "quick-reviews") return <div className="page-stack">
    <div className="header-actions"><Link className="button button-secondary" href={`/w/${workspaceSlug}/pulse`}>Back to Pulse check-ins</Link></div>
    <ReviewWorkspace slug={workspaceSlug} kind="PULSE" searchParams={searchParams} />
  </div>;
  return <PulseWorkspace slug={workspaceSlug} query={query} />;
}
