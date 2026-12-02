import { FormalReviewWorkspace, type FormalReviewSearch } from "@/modules/talent/formal-review-page";

export const metadata = { title: "Performance reviews" };

export default async function Performance({ params, searchParams }: { params: Promise<{ workspaceSlug: string }>; searchParams: FormalReviewSearch }) {
  const { workspaceSlug } = await params;
  return <FormalReviewWorkspace slug={workspaceSlug} searchParams={searchParams} />;
}
