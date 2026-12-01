import Link from "next/link";

export default function WorkspaceNotFound() {
  return (
    <section className="card empty-state">
      <h1>Page unavailable</h1>
      <p>The page may have moved or require different workspace access.</p>
      <Link className="button button-primary" href="/login">Go to your workspace</Link>
    </section>
  );
}
