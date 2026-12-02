import Link from "next/link";
import { reviewPageSize, reviewQueueHref } from "./review-queue";

export function ReviewQueueFooter({ path, page, total }: { path: string; page: number; total: number }) {
  const first = (page - 1) * reviewPageSize + 1;
  const last = Math.min(page * reviewPageSize, total);
  return <footer className="table-footer">
    <span>{first}–{last} of {total}</span>
    {total > reviewPageSize && <nav className="pagination" aria-label="Review queue pages">
      {page > 1 && <Link className="button button-secondary" href={reviewQueueHref(path, page - 1)}>Previous page</Link>}
      {last < total && <Link className="button button-secondary" href={reviewQueueHref(path, page + 1)}>Next page</Link>}
    </nav>}
  </footer>;
}
