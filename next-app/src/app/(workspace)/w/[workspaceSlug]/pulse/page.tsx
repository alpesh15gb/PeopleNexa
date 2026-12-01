import { ReviewWorkspace } from "@/modules/talent/review-page";
import type { TalentSearch } from "@/modules/talent/ui";

export const metadata = { title: "Performance Pulse" };

export default async function Pulse({ params, searchParams }: { params: Promise<{ workspaceSlug: string }>; searchParams: TalentSearch }) {
  const { workspaceSlug } = await params;
  return <ReviewWorkspace slug={workspaceSlug} kind="PULSE" searchParams={searchParams} />;
}
