import type { Prisma } from "@prisma/client";
import Link from "next/link";
import { notFound } from "next/navigation";
import { hasTenantGrant } from "@/lib/access";
import { db } from "@/lib/db";
import { moduleEmployeeWhere } from "@/lib/module-access";
import { employeeDate } from "@/lib/presentation";
import { isoDate } from "@/modules/workforce/calendar";
import { acknowledgePulseCheckIn, addPulseCheckIn, completePulseFollowUp, savePulseCadence } from "./pulse-actions";
import { canCheckInForSelf, canSeePulseTeam, pulseCalendar, pulseFollowUpWhere, pulseReviewerWhere, pulseVisibleWhere, scheduledPulseCheckIn } from "./pulse-access";
import { PulseFields } from "./pulse-fields";
import { talentContext, validId } from "./server";
import { Button, Empty, Input, Panel, TalentNotice, TalentPage, staffName } from "./ui";

type Query = Record<string, string | string[] | undefined>;
const pageSize = 12;
const personSelect = { id: true, firstName: true, lastName: true, managerId: true } as const;

export async function PulseWorkspace({ slug, query }: { slug: string; query: Query }) {
  const { workspace, tenantId } = await talentContext(slug, "pulse");
  const path = `/w/${slug}/pulse`;
  const self = workspace.membership.employeeId;
  const canSelf = canCheckInForSelf(workspace);
  const canTeam = canSeePulseTeam(workspace);
  const canManage = hasTenantGrant(workspace, "pulse", "manage");
  const view = query.view === "team" ? "team" : query.view === "follow-ups" ? "follow-ups" :
    query.view === "settings" ? "settings" : !canSelf && canTeam ? "team" : "mine";
  if (view === "team" && !canTeam || view === "settings" && !canManage) notFound();
  const calendar = await pulseCalendar(tenantId);
  const today = isoDate(calendar.today);
  const name = view === "team" && typeof query.name === "string" ? query.name.trim().slice(0, 120) : "";
  const personId = view === "team" && typeof query.employee === "string" && validId(query.employee) ? query.employee : null;
  const teamConditions: Prisma.EmployeeWhereInput = {
    AND: [moduleEmployeeWhere(workspace, "pulse")], id: self ? { not: self } : undefined,
  };
  const nameConditions: Prisma.EmployeeWhereInput[] = name.split(/\s+/).filter(Boolean).slice(0, 4).map((part) => ({
    OR: [
      { firstName: { contains: part, mode: "insensitive" } },
      { lastName: { contains: part, mode: "insensitive" } },
      { employeeNumber: { contains: part, mode: "insensitive" } },
    ],
  }));
  const [selected, people, me, thisPeriod] = await Promise.all([
    personId ? db.employee.findFirst({ where: { AND: [teamConditions, { id: personId }] }, select: personSelect }) : null,
    view === "team" ? db.employee.findMany({
      where: { AND: [teamConditions, ...nameConditions] },
      select: personSelect, orderBy: [{ lastName: "asc" }, { firstName: "asc" }, { id: "asc" }], take: 101,
    }) : [],
    view === "mine" && canSelf && self ? db.employee.findFirst({ where: { id: self, tenantId }, select: personSelect }) : null,
    view === "mine" && canSelf && self && calendar.period ? scheduledPulseCheckIn(db, tenantId, self, calendar.period) : null,
  ]);
  if (personId && !selected) notFound();
  const editable = selected ? await db.employee.findFirst({
    where: { id: selected.id, status: { not: "INACTIVE" }, AND: [pulseReviewerWhere(workspace)] }, select: { id: true },
  }) : null;
  const due = view === "mine" && canSelf && calendar.period && !thisPeriod ? calendar.period : null;
  const requestedPage = typeof query.page === "string" && /^\d{1,7}$/.test(query.page) ? Math.max(1, Number(query.page)) : 1;
  const where: Prisma.PulseCheckInWhereInput = view === "follow-ups" ? pulseFollowUpWhere(workspace) : {
    AND: [pulseVisibleWhere(workspace)],
    employeeId: view === "team" ? selected?.id ?? (self ? { not: self } : undefined) : self ?? { in: [] },
    employee: view === "team" && !selected && name ? { AND: nameConditions } : undefined,
  };
  const total = view === "settings" ? 0 : await db.pulseCheckIn.count({ where });
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(requestedPage, pages);
  const records = total ? await db.pulseCheckIn.findMany({
    where, skip: (page - 1) * pageSize, take: pageSize,
    orderBy: view === "follow-ups" ? [{ followUpDueDate: "asc" }, { id: "asc" }] : [{ createdAt: "desc" }, { id: "desc" }],
    select: { id: true, wins: true, supportNeeded: true, visibility: true, authorId: true, createdAt: true,
      employeeId: true, employee: { select: personSelect }, author: { select: { name: true } }, acknowledgedAt: true,
      followUp: true, followUpAssigneeId: true, followUpDueDate: true, followUpCompletedAt: true,
      followUpAssignee: { select: personSelect }, periodStart: true },
  }) : [];
  const href = (next: string, number?: number) => {
    const params = new URLSearchParams(next !== "mine" ? { view: next } : {});
    if (next === "team" && number) {
      if (selected) params.set("employee", selected.id);
      if (name) params.set("name", name);
    }
    if (number && number > 1) params.set("page", String(number));
    return path + (params.size ? `?${params}` : "");
  };
  const tab = (value: string, label: string) => <Link href={href(value)} aria-current={view === value ? "page" : undefined}>{label}</Link>;
  const stamp = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: calendar.timeZone });
  const subject = editable && selected ? selected : me;
  const isWriting = Boolean(due || editable || (query.write === "1" && !query.notice));

  return <TalentPage title="Performance Pulse" description="Share a short update, ask for support, and keep follow-ups visible."
    links={[{ href: `/w/${slug}/inbox`, label: "Back to Inbox" }]}>
    <nav className="card profile-tabs" aria-label="Pulse views">
      {canSelf && tab("mine", "My check-ins")}
      {canTeam && tab("team", "Team check-ins")}
      {self && tab("follow-ups", "My follow-ups")}
      {tab("quick-reviews", "Quick reviews")}
      {canManage && tab("settings", "Settings")}
    </nav>
    <TalentNotice search={Promise.resolve(query)} />

    {view === "settings" && <Panel title="Scheduled check-ins">
      <p>When a period starts, employees with Pulse access see one check-in in Inbox. Changes to the schedule apply to the whole workspace.</p>
      <form action={savePulseCadence.bind(null, slug)}>
        <div className="form-grid">
          <label className="field">Frequency<select name="cadence" defaultValue={calendar.cadence?.intervalDays ?? "OFF"}>
            <option value="OFF">Off</option><option value="7">Weekly</option>
            <option value="14">Every two weeks</option><option value="28">Every four weeks</option>
          </select></label>
          <Input name="start date" label="First period starts" type="date" required={false}
            value={calendar.cadence?.startsOn ? isoDate(calendar.cadence.startsOn) : today} />
        </div>
        <div className="form-actions"><Button>Save schedule</Button></div>
      </form>
    </Panel>}

    {view === "team" && <Panel title="Find a team member">
      <form action={path} className="filter-bar">
        <input name="view" type="hidden" value="team" />
        <Input name="name" label="Name or employee number" value={name} required={false} />
        <label className="field">Employee<select name="employee" defaultValue={selected?.id ?? ""}>
          <option value="">All employees in scope</option>
          {selected && !people.slice(0, 100).some(({ id }) => id === selected.id) && <option value={selected.id}>{staffName(selected)}</option>}
          {people.slice(0, 100).map((person) => <option key={person.id} value={person.id}>{staffName(person)}</option>)}
        </select></label>
        <Button secondary>Show check-ins</Button>
      </form>
      {people.length > 100 && <p className="muted">Search by name or employee number to find more people.</p>}
      {!selected && <p className="muted">Select an employee to record feedback for them.</p>}
    </Panel>}

    {view === "mine" && me && !isWriting && <div className="header-actions">
      <Link className="button button-primary" href={`${path}?write=1`}>New check-in</Link>
      {thisPeriod && calendar.period && <span className="muted">Scheduled check-in complete through {employeeDate(calendar.period.end)}.</span>}
    </div>}
    {subject && isWriting && <Panel title={view === "team" ? `Add feedback for ${staffName(subject)}` : due ? "Scheduled check-in" : "New check-in"}>
      {due && <p>Due {employeeDate(due.end)}. Your update completes this period’s Inbox task.</p>}
      <form action={addPulseCheckIn.bind(null, slug, view === "team" ? subject.id : "", Boolean(due),
        due ? `${due.version}:${due.start.toISOString()}` : "")}>
        <PulseFields team={view === "team"} canAssignManager={Boolean(subject.managerId)} today={today} />
        <div className="form-actions"><Button>{due ? "Complete check-in" : "Save check-in"}</Button></div>
      </form>
      {view === "mine" && !due && <p><Link href={path}>Back to check-ins</Link></p>}
    </Panel>}
    {!canSelf && view === "mine" && <Panel title="My check-ins"><Empty>Ask your administrator to link your employee record to enable check-ins.</Empty></Panel>}

    {view !== "settings" && <Panel title={view === "follow-ups" ? "Open follow-ups assigned to me" : "Check-in history"}>
      {!records.length ? <Empty>{view === "follow-ups" ? "You have no open follow-ups." : "There are no check-ins to show yet."}</Empty> :
        <ul className="activity-list">{records.map((record) => <li key={record.id}>
          <article className="page-stack" style={{ minWidth: 0, width: "100%", overflowWrap: "anywhere" }}>
            <div>
              <strong>{view === "mine" ? record.author.name : staffName(record.employee)}</strong>{" "}
              <span className={record.visibility === "SHARED" ? "badge badge-active" : "badge"}>
                {record.visibility === "SHARED" ? "Shared with employee" : "Managers and HR"}
              </span>
              <small className="cell-meta">{stamp.format(record.createdAt)}{view === "mine" ? "" : ` · Added by ${record.author.name}`}</small>
            </div>
            {record.periodStart && <p className="muted">Scheduled period starting {employeeDate(record.periodStart)}</p>}
            {record.followUp && record.followUpDueDate && <div>
              <p><strong>Follow-up</strong> · {record.followUp}</p>
              <small>{record.followUpAssignee && staffName(record.followUpAssignee)} · Due {employeeDate(record.followUpDueDate)}
                {record.followUpCompletedAt ? " · Completed" : isoDate(record.followUpDueDate) < today ? " · Overdue" : " · Open"}
              </small>
              {!record.followUpCompletedAt && record.followUpAssigneeId === self && <form action={completePulseFollowUp.bind(null, slug, record.id)}>
                <div className="form-actions"><Button secondary>Mark follow-up complete</Button></div>
              </form>}
            </div>}
            {(record.wins || record.supportNeeded) && <details>
              <summary>Read check-in</summary>
              {record.wins && <p><strong>What went well</strong><br />{record.wins}</p>}
              {record.supportNeeded && <p><strong>Blockers or support needed</strong><br />{record.supportNeeded}</p>}
            </details>}
            {record.visibility === "SHARED" && record.employeeId === self && record.authorId !== workspace.user.id && canSelf &&
              (record.acknowledgedAt ? <p className="muted">You acknowledged this feedback.</p> :
                <form action={acknowledgePulseCheckIn.bind(null, slug, record.id)}><Button secondary>Acknowledge feedback</Button></form>)}
          </article>
        </li>)}</ul>}
      {pages > 1 && <nav className="table-footer" aria-label="Check-in pagination">
        <span>Page {page} of {pages}</span>
        <div className="header-actions">
          {page > 1 && <Link className="button button-secondary" href={href(view, page - 1)}>Previous</Link>}
          {page < pages && <Link className="button button-secondary" href={href(view, page + 1)}>Next</Link>}
        </div>
      </nav>}
    </Panel>}
  </TalentPage>;
}
