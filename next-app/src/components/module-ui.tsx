import type { ReactNode } from "react";

export type ModuleQuery = Promise<Record<string, string | string[] | undefined>>;
const statuses: Record<string, string> = {
  OPEN: "Open", CLOSED: "Closed", DRAFT: "Draft", LIVE: "Published", QUEUED: "Queued",
  RUNNING: "Processing", READY: "Ready", FAILED: "Failed", EXPIRED: "Expired", PENDING: "Pending",
  APPROVED: "Approved", REJECTED: "Rejected", SUBMITTED: "Submitted", IN_REVIEW: "In review",
  RESOLVED: "Resolved", INVESTIGATING: "Investigating", INVESTIGATED: "Findings recorded",
  ACTION_ISSUED: "Action issued", ACKNOWLEDGED: "Acknowledged", APPEALED: "Appealed",
};

export function ModuleHeader({ title, description }: { title: string; description: string }) {
  return <header className="page-header"><div><h1>{title}</h1><p>{description}</p></div></header>;
}

export async function ModuleFeedback({ query }: { query: ModuleQuery }) {
  const state = await query;
  if (typeof state.error === "string") return <p className="form-error" role="alert">{state.error.slice(0, 250)}</p>;
  if (state.saved === "1") return <p className="module-success" role="status">Saved successfully.</p>;
  return null;
}

export function ModuleCard({ title, children }: { title: string; children: ReactNode }) {
  return <section className="card form-section"><h2>{title}</h2>{children}</section>;
}

export function ModuleStatus({ state }: { state: string }) {
  return <span className={`badge ${["APPROVED", "READY", "LIVE", "RESOLVED"].includes(state) ? "badge-active" : ""}`}>{statuses[state] ?? state}</span>;
}

export function EmptyRow({ span, message }: { span: number; message: string }) {
  return <tr><td colSpan={span}>{message}</td></tr>;
}
