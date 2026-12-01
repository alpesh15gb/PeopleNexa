import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { Empty, Panel, TalentPage } from "@/modules/talent/ui";

export const metadata = { title: "Careers" };
export const dynamic = "force-dynamic";

export default async function Careers({ params }: { params: Promise<{ workspaceSlug: string }> }) {
  const { workspaceSlug: slug } = await params;
  const tenant = await db.tenant.findUnique({ where: { slug }, select: { id: true, name: true } });
  if (!tenant) notFound();
  const positions = await db.vacancy.findMany({
    where: { tenantId: tenant.id, state: "PUBLISHED" }, orderBy: { publishedAt: "desc" }, take: 100,
    select: { id: true, title: true, location: true, department: true, positions: true, _count: { select: { applications: { where: { stage: "HIRED" } } } } },
  });
  const open = positions.filter((position) => position._count.applications < position.positions);
  return (
    <main className="workspace-content">
      <TalentPage title={`Careers at ${tenant.name}`} description="Explore current openings and submit an application.">
        <Panel title="Open positions">
          {!open.length && <Empty>There are no open positions right now.</Empty>}
          <ul className="activity-list">
            {open.map((job) => <li key={job.id}><div><strong>{job.title}</strong><small className="cell-meta">{job.department} · {job.location}</small></div><Link className="button button-secondary" href={`/jobs/${slug}/${job.id}`}>View position</Link></li>)}
          </ul>
        </Panel>
      </TalentPage>
    </main>
  );
}
