import Link from "next/link";

export default function WorkspaceNotFound() {
  return (
    <section className="card empty-state">
      <h1>Page unavailable</h1>
      <p>Return to your workspace to find the pages available to you.</p>
      <Link className="button button-primary" href="/workspaces">Back to my workspace</Link>
    </section>
  );
}
