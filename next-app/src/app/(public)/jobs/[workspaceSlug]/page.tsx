import { Prisma } from "@prisma/client";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { ModuleQuery } from "@/components/module-ui";
import { db } from "@/lib/db";
import { Button, Empty, Input, Panel, TalentPage } from "@/modules/talent/ui";

export const metadata = { title: "Careers" };
export const dynamic = "force-dynamic";

const pageSize = 20;
type Position = { id: string; title: string; location: string; department: string };

export default async function Careers({ params, searchParams }: { params: Promise<{ workspaceSlug: string }>; searchParams: ModuleQuery }) {
  const [{ workspaceSlug: slug }, query] = await Promise.all([params, searchParams]);
  const tenant = await db.tenant.findUnique({ where: { slug }, select: { id: true, name: true } });
  if (!tenant) notFound();
  const role = typeof query.q === "string" ? query.q.trim().slice(0, 120) : "";
  const site = typeof query.location === "string" ? query.location.trim().slice(0, 120) : "";
  const requestedPage = typeof query.page === "string" && /^\d{1,8}$/.test(query.page) ? Math.max(1, Number(query.page)) : 1;
  const openPositions = Prisma.sql`
    FROM "Vacancy" vacancy
    WHERE vacancy."tenantId" = ${tenant.id}::uuid AND vacancy.state = 'PUBLISHED'
      AND vacancy.positions > (
        SELECT COUNT(*) FROM "Application" application
        WHERE application."tenantId" = vacancy."tenantId" AND application."vacancyId" = vacancy.id AND application.stage = 'HIRED'
      )
      ${role ? Prisma.sql`AND (strpos(lower(vacancy.title), lower(${role})) > 0 OR strpos(lower(vacancy.department), lower(${role})) > 0)` : Prisma.empty}
      ${site ? Prisma.sql`AND strpos(lower(vacancy.location), lower(${site})) > 0` : Prisma.empty}
  `;
  const { page, pages, positions, total } = await db.$transaction(async (tx) => {
    const [count] = await tx.$queryRaw<{ total: number }[]>`SELECT COUNT(*)::int AS total ${openPositions}`;
    const total = count.total;
    const pages = Math.max(1, Math.ceil(total / pageSize));
    const page = Math.min(requestedPage, pages);
    const positions = total ? await tx.$queryRaw<Position[]>`
      SELECT vacancy.id, vacancy.title, vacancy.location, vacancy.department ${openPositions}
      ORDER BY vacancy."publishedAt" DESC NULLS LAST, vacancy.id
      LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}
    ` : [];
    return { total, page, pages, positions };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
  const path = `/jobs/${slug}`;
  const pageHref = (number: number) => {
    const filter = new URLSearchParams();
    if (role) filter.set("q", role);
    if (site) filter.set("location", site);
    if (number > 1) filter.set("page", String(number));
    return path + (filter.size ? `?${filter}` : "");
  };
  return (
    <main className="workspace-content">
      <TalentPage title={`Careers at ${tenant.name}`} description="Explore current openings and submit an application.">
        <Panel title="Open positions">
          <form action={path} className="filter-bar">
            <Input name="q" label="Role or department" value={role} required={false} />
            <Input name="location" label="Location" value={site} required={false} />
            <Button secondary>Find jobs</Button>
            {(role || site) && <Link href={path}>Clear filters</Link>}
          </form>
          {!positions.length && <Empty>{role || site ? "No open positions match these filters." : "There are no open positions right now."}</Empty>}
          <ul className="activity-list">
            {positions.map((job) => <li key={job.id}><div><strong>{job.title}</strong><small className="cell-meta">{job.department} · {job.location}</small></div><Link className="button button-secondary" aria-label={`View position: ${job.title}`} href={`${path}/${job.id}`}>View position</Link></li>)}
          </ul>
          {pages > 1 && <nav className="table-footer" aria-label="Open position pages">
            <p>{total} openings · Page {page} of {pages}</p>
            <div className="header-actions">
              {page > 1 && <Link className="button button-secondary" href={pageHref(page - 1)}>Previous</Link>}
              {page < pages && <Link className="button button-secondary" href={pageHref(page + 1)}>Next</Link>}
            </div>
          </nav>}
        </Panel>
      </TalentPage>
    </main>
  );
}
