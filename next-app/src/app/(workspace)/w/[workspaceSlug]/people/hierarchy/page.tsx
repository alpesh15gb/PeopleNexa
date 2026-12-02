import {
  Building2, ChevronRight, GitBranch, Mail, MapPin, Network, Search, UserRoundCog, UserRoundPlus, UsersRound,
} from "lucide-react";
import Link from "next/link";
import styles from "@/components/company-hierarchy.module.css";
import { ChartViewport } from "@/components/chart-viewport";
import { changeReportingManager } from "@/modules/people/hierarchy-actions";
import type { ChartBranch } from "@/modules/people/hierarchy-tree";
import { getHierarchyPage } from "@/modules/people/hierarchy-view";
import { WorkforceForm } from "@/modules/workforce/form";

export const metadata = { title: "Company hierarchy" };

type HierarchyPageData = Awaited<ReturnType<typeof getHierarchyPage>>;
type HierarchyNode = NonNullable<HierarchyPageData["person"]>;
type QueryValue = string | string[] | undefined;

const loginLabels = {
  active: "Login active",
  pending: "Invitation pending",
  none: "No login yet",
  suspended: "Access suspended",
  "password-change": "Password change required",
  "needs-email": "Work email needed",
};

const loginActions = {
  active: "Manage access",
  pending: "Manage invitation",
  none: "Invite to workspace",
  suspended: "Manage access",
  "password-change": "Manage access",
  "needs-email": "Add work email",
};

function text(value: QueryValue) {
  return typeof value === "string" ? value : undefined;
}

function fullName(person: HierarchyNode) {
  return `${person.firstName} ${person.lastName}`;
}

function PersonIdentity({ person }: { person: HierarchyNode }) {
  return <>
    <span className={styles.avatar} aria-hidden="true">{person.firstName[0]}{person.lastName[0]}</span>
    <span className={styles.identity}>
      <strong>{fullName(person)}</strong>
      <small>{person.jobTitle}</small>
    </span>
  </>;
}

function ChartCard({ person, href }: { person: HierarchyNode; href?: string }) {
  const content = <>
    <div className={styles.cardIdentity}>
      <PersonIdentity person={person} />
      {href && <ChevronRight className={styles.cardArrow} size={16} aria-hidden="true" />}
    </div>
    {(person.location || person.reportCount > 0) && <div className={styles.cardMeta}>
      {person.location && <span><MapPin size={13} aria-hidden="true" /> {person.location}</span>}
      {person.reportCount > 0 && <span><UsersRound size={13} aria-hidden="true" /> {person.reportCount} {person.reportCount === 1 ? "report" : "reports"}</span>}
    </div>}
    {person.status === "INACTIVE" && <span className={styles.inactive}>Inactive</span>}
  </>;

  return href ? <Link href={href} className={styles.personCard}>{content}</Link>
    : <article className={`${styles.personCard} ${styles.selectedCard}`} aria-label={`Selected employee, ${fullName(person)}`}>{content}</article>;
}

function OrgBranch({ branch, personHref, teamHref, root = false }: {
  branch: ChartBranch<HierarchyNode>;
  personHref: (id: string) => string;
  teamHref: (id: string) => string;
  root?: boolean;
}) {
  const { person, children } = branch;
  const groups = new Map<string, { label: string | null; children: ChartBranch<HierarchyNode>[] }>();
  for (const child of children) {
    const label = child.person.reportingGroup;
    const key = label ? `group:${label.normalize("NFKC").toLowerCase()}` : `person:${child.person.id}`;
    const group = groups.get(key);
    if (group) group.children.push(child);
    else groups.set(key, { label, children: [child] });
  }
  const hidden = person.reportCount - children.length;
  return <>
    <div className={styles.treeNode}><ChartCard person={person} href={root ? undefined : personHref(person.id)} /></div>
    {hidden > 0 && <Link className={styles.treeMore} href={teamHref(person.id)}>
      {children.length ? `See all ${person.reportCount} direct reports` : `View ${hidden} direct ${hidden === 1 ? "report" : "reports"}`}
    </Link>}
    {!!groups.size && <div className={styles.treeChildren}>
      <ul className={styles.treeRow}>
        {[...groups].map(([key, group]) => <li key={key}>
          {group.label ? <>
            <span className={styles.treeGroupName}>{group.label}</span>
            <div className={styles.treeChildren}>
              <ul className={styles.treeRow}>
                {group.children.map((child) => <li key={child.person.id}>
                  <OrgBranch branch={child} personHref={personHref} teamHref={teamHref} />
                </li>)}
              </ul>
            </div>
          </> : <OrgBranch branch={group.children[0]} personHref={personHref} teamHref={teamHref} />}
        </li>)}
      </ul>
    </div>}
  </>;
}

export default async function CompanyHierarchyPage({ params, searchParams }: {
  params: Promise<{ workspaceSlug: string }>;
  searchParams: Promise<Record<string, QueryValue>>;
}) {
  const [{ workspaceSlug }, query] = await Promise.all([params, searchParams]);
  const data = await getHierarchyPage(workspaceSlug, {
    person: text(query.person), q: text(query.q), location: text(query.location), department: text(query.department),
    page: text(query.page), inactive: text(query.inactive), levels: text(query.levels),
  });
  const { companyName, companyScope, canEdit, canAdd, summary, person, parent, parents, reports, reportsTotal, roots,
    results, total, page, pages, locations, departments, q, location, department, showInactive, managerChoices, chart, levels } = data;
  const peoplePath = `/w/${workspaceSlug}/people`;
  const hierarchyPath = `${peoplePath}/hierarchy`;
  const filtered = Boolean(q || location || department || showInactive);
  const browsing = query.page === "1" || page > 1;
  const teamView = query.view === "team";

  function hierarchyHref(employeeId: string | null, nextPage = page, keepResults = false, showTeam = teamView, depth = levels) {
    const next = new URLSearchParams();
    if (employeeId) next.set("person", employeeId);
    if (showTeam) next.set("view", "team");
    if (depth !== 3) next.set("levels", String(depth));
    if (q) next.set("q", q);
    if (location) next.set("location", location);
    if (department) next.set("department", department);
    if (showInactive) next.set("inactive", "1");
    if (nextPage > 1 || keepResults) next.set("page", String(nextPage));
    return next.size ? `${hierarchyPath}?${next}` : hierarchyPath;
  }

  function personHref(employeeId: string) {
    return `${hierarchyHref(employeeId, page, browsing)}#reporting-chart`;
  }
  function teamHref(employeeId: string) {
    return `${hierarchyHref(employeeId, page, browsing, true)}#reporting-chart`;
  }

  const filterResults = <div className={styles.resultBody}>
    {results.length ? <ul className={styles.peopleList}>
      {results.map((entry) => <li key={entry.id}>
        <Link href={personHref(entry.id)} aria-current={person?.id === entry.id ? "true" : undefined}>
          <PersonIdentity person={entry} />
          <ChevronRight className={styles.cardArrow} size={16} aria-hidden="true" />
        </Link>
      </li>)}
    </ul> : <p className={styles.hint}>No people match these filters.</p>}
    {pages > 1 && <nav className={styles.pager} aria-label="Employee results pages">
      <small>Page {page} of {pages}</small>
      <div>
        {page > 1 && <Link className="button button-secondary" href={`${hierarchyHref(person?.id ?? null, page - 1, true)}#hierarchy-results`}>Previous</Link>}
        {page < pages && <Link className="button button-secondary" href={`${hierarchyHref(person?.id ?? null, page + 1, true)}#hierarchy-results`}>Next</Link>}
      </div>
    </nav>}
  </div>;

  return <div className="page-stack">
    <header className="page-header">
      <div>
        <p className="eyebrow">People</p>
        <h1>Company hierarchy</h1>
        <p>{companyScope ? "Explore reporting lines and find people across your branches and departments." : "Explore reporting lines for your visible team."}</p>
      </div>
      <div className="header-actions">
        <Link className="button button-secondary" href={peoplePath}>Employee directory</Link>
        {canAdd && <Link className="button button-primary" href={`${peoplePath}/new`}><UserRoundPlus size={16} aria-hidden="true" /> Add employee</Link>}
      </div>
    </header>

    <details className={`card ${styles.finder}`} open={filtered || browsing}>
      <summary>Find people</summary>
      <form action={`${hierarchyPath}#hierarchy-results`} className={styles.filters}>
        {person && <input name="person" type="hidden" value={person.id} />}
        {teamView && <input name="view" type="hidden" value="team" />}
        {levels !== 3 && <input name="levels" type="hidden" value={levels} />}
        <input name="page" type="hidden" value="1" />
        <label className={`field ${styles.search}`}><span>Name, title, or employee ID</span>
          <input name="q" type="search" maxLength={100} defaultValue={q} placeholder="Search people" />
        </label>
        <label className="field"><span>Branch or site</span>
          <select name="location" defaultValue={location}>
            <option value="">All locations</option>
            {locations.map((entry) => <option key={entry} value={entry}>{entry}</option>)}
          </select>
        </label>
        <label className="field"><span>Department</span>
          <select name="department" defaultValue={department}>
            <option value="">All departments</option>
            {departments.map((entry) => <option key={entry} value={entry}>{entry}</option>)}
          </select>
        </label>
        <button type="submit" className={`button button-secondary ${styles.searchButton}`}><Search size={15} aria-hidden="true" /> Search</button>
        <label className={styles.showInactive}><input type="checkbox" name="inactive" value="1" defaultChecked={showInactive} /> Include inactive employees</label>
        {filtered && <Link className={styles.clear} href={person ? `${hierarchyPath}?person=${encodeURIComponent(person.id)}` : hierarchyPath}>Clear filters</Link>}
      </form>
      {(filtered || browsing) ? <div className={styles.results} id="hierarchy-results">
        <h3>{total} {total === 1 ? "person" : "people"} found</h3>
        {filterResults}
      </div> : total > 0 && <details className={styles.results} id="hierarchy-results">
        <summary>Browse employees</summary>
        {filterResults}
      </details>}
    </details>

    {person && chart ? <div className={`${styles.layout} ${teamView ? "" : styles.overviewLayout}`}>
      <section className={`card ${styles.chart}`} id="reporting-chart" aria-labelledby="reporting-chart-title" tabIndex={-1}>
        <div className={styles.chartHeading}>
          <span className={styles.headingIcon}><Network size={20} aria-hidden="true" /></span>
          <div><h2 id="reporting-chart-title">Reporting chart</h2><p>{companyScope ? companyName : "Your visible team"}</p></div>
          <Link href="#hierarchy-person" className={styles.mobileDetails}>Employee details</Link>
        </div>
        <nav aria-label="Reporting chain" className={styles.trail}>
          <ol>
            <li><Link href={hierarchyHref(null, 1)}>{companyScope ? "Company" : "Team"}</Link></li>
            {parents.map((ancestor) => <li key={ancestor.id}><ChevronRight size={14} aria-hidden="true" />
              <Link href={personHref(ancestor.id)}>{fullName(ancestor)}</Link>
            </li>)}
            <li aria-current="page"><ChevronRight size={14} aria-hidden="true" /> <span>{fullName(person)}</span></li>
          </ol>
        </nav>
        <nav className={styles.chartControls} aria-label="Chart views">
          <div>
            <Link className={!teamView ? styles.currentControl : undefined} aria-current={!teamView ? "page" : undefined}
              href={`${hierarchyHref(person.id, page, browsing, false)}#reporting-chart`}>Organization chart</Link>
            <Link className={teamView ? styles.currentControl : undefined} aria-current={teamView ? "page" : undefined}
              href={teamHref(person.id)}>Direct team</Link>
          </div>
          {!teamView && <div aria-label="Visible reporting levels">
            {([2, 3, 4] as const).map((depth) => <Link key={depth} className={depth === levels ? styles.currentControl : undefined}
              aria-current={depth === levels ? "true" : undefined}
              href={`${hierarchyHref(person.id, page, browsing, false, depth)}#reporting-chart`}>{depth} levels</Link>)}
          </div>}
        </nav>
        {!teamView ? <ChartViewport key={`${person.id}-${levels}`} className={styles.treeViewport}>
          <div className={styles.tree}>
            <OrgBranch branch={chart} personHref={personHref} teamHref={teamHref} root />
          </div>
        </ChartViewport> : <div className={styles.canvas}>
          {parent && <div className={styles.level}>
            <p className={styles.levelLabel}>Reports to</p>
            <ChartCard person={parent} href={personHref(parent.id)} />
            <span aria-hidden="true" className={styles.spine} />
          </div>}
          <div className={styles.level}>
            {companyScope && !parent && !person.managerId && !person.broken && <p className={styles.levelLabel}>Top-level employee</p>}
            <ChartCard person={person} />
          </div>
          {reports.length ? <div className={styles.reports}>
            <span aria-hidden="true" className={styles.spine} />
            <p className={styles.levelLabel}>Direct reports <span>{reportsTotal}</span></p>
            <ul className={styles.reportGrid}>
              {reports.map((report) => <li key={report.id}><ChartCard person={report} href={personHref(report.id)} /></li>)}
            </ul>
            {reportsTotal > reports.length && <p className={styles.hint}>Showing {reports.length} of {reportsTotal}. Find the rest with search.</p>}
          </div> : <p className={styles.noReports}>{companyScope ? "No direct reports" : "No direct reports in your view"}</p>}
        </div>}
      </section>

      <aside className={styles.side}>
        <section className={`card ${styles.detailPanel}`} id="hierarchy-person" aria-labelledby="hierarchy-person-title" tabIndex={-1}>
          <div className={styles.detailHeading}>
            <span className={styles.headingIcon}><UserRoundCog size={19} aria-hidden="true" /></span>
            <div><h2 id="hierarchy-person-title">{fullName(person)}</h2><p>{person.jobTitle} · {person.employeeNumber}</p></div>
          </div>
          {(person.location || person.department) && <ul className={styles.assignment}>
            {person.location && <li><MapPin size={15} aria-hidden="true" /> {person.location}</li>}
            {person.department && <li><Building2 size={15} aria-hidden="true" /> {person.department}</li>}
          </ul>}
          {person.broken && <p className={styles.warning}>This reporting line needs review.{canEdit && " Choose an available manager or place this employee at the top level."}</p>}
          {canEdit && <div className={styles.detailArea}>
            <h3>Reporting line and chart group</h3>
            <WorkforceForm action={changeReportingManager.bind(null, workspaceSlug, person.id, person.version)} submit="Save reporting line" key={person.id}>
              <label className="field"><span>Reports to</span>
                <select key={person.version} name="managerId" defaultValue={person.managerId ?? ""} aria-describedby="hierarchy-manager-help">
                  <option value="">Top level</option>
                  {person.managerId && !managerChoices.some((manager) => manager.id === person.managerId) &&
                    <option value={person.managerId}>Current manager</option>}
                  {managerChoices.map((manager) => <option key={manager.id} value={manager.id}>{manager.label || manager.name}</option>)}
                </select>
              </label>
              <label className="field"><span>Chart group</span>
                <input name="reportingGroup" key={`group-${person.version}`} maxLength={80}
                  defaultValue={person.reportingGroup ?? ""} placeholder="e.g. Regional Heads" aria-describedby="hierarchy-group-help" />
              </label>
              <p className={styles.hint} id="hierarchy-group-help">Optional. Give people under the same manager the same label to group their branches in the chart.</p>
              <p className={styles.hint} id="hierarchy-manager-help">Changing the manager updates direct-report access for roles that use it.</p>
            </WorkforceForm>
          </div>}
          {person.login && <div className={styles.detailArea}>
            <h3>Workspace login</h3>
            <p className={styles.loginState}>
              <span className={`badge${person.login.status === "active" ? " badge-active" : person.login.status === "pending" ? " badge-on-leave" : ""}`}>{loginLabels[person.login.status]}</span>
              {person.login.role && <span>{person.login.role}</span>}
            </p>
            {person.login.url && <Link className="button button-secondary" href={person.login.url}>
              {person.login.status === "none" && <Mail size={15} aria-hidden="true" />}{loginActions[person.login.status]}
            </Link>}
          </div>}
          <Link className={styles.profileLink} href={`${peoplePath}/${person.id}?tab=employment`}>Open employee profile <ChevronRight size={15} aria-hidden="true" /></Link>
        </section>

        {roots.length > 1 && <details className={`card ${styles.roots}`}>
          <summary><GitBranch size={17} aria-hidden="true" /> Top-level people <span className="badge">{summary.roots}</span></summary>
          <ul className={styles.peopleList}>
            {roots.map((entry) => <li key={entry.id}>
              <Link href={personHref(entry.id)} aria-current={person.id === entry.id ? "true" : undefined}>
                <PersonIdentity person={entry} />
                <ChevronRight className={styles.cardArrow} size={16} aria-hidden="true" />
              </Link>
            </li>)}
          </ul>
          {summary.roots > roots.length && <p className={styles.hint}>Showing {roots.length} of {summary.roots}. Find the rest with search.</p>}
        </details>}
      </aside>
    </div> : <section className={`card ${styles.empty}`}>
      <span className={styles.headingIcon}><Network size={22} aria-hidden="true" /></span>
      <div><h2>No employees to show</h2><p>{canAdd ? "Add an employee to start the reporting chart." : "Your reporting chart appears when an employee is available in your view."}</p></div>
    </section>}
  </div>;
}
