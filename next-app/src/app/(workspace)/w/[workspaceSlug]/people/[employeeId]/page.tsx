import { BriefcaseBusiness, Building2, Mail, MapPin, Pencil, UserRound } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { can, employeeWhere, hasTenantGrant } from "@/lib/access";
import { requireWorkspace } from "@/lib/auth";
import { db } from "@/lib/db";
import { moduleEmployeeWhere } from "@/lib/module-access";
import { seesOnlyOwnRecord } from "@/lib/workspace-navigation";
import { invitationDeliveryLabel, invitationStatus } from "@/modules/identity/invitation-copy";
import { normalizeEmail } from "@/modules/identity/validation";
import { employeeDate, employeeProfile, employmentTypeNames, isRecordId, statusNames } from "@/modules/people/employee";
import { directoryHref, employeeHref, profileTab, readDirectoryContext } from "../directory-context";

const tabs = [
  { id: "overview", label: "Overview" },
  { id: "employment", label: "Employment" },
  { id: "contact", label: "Contact" },
] as const;

function Detail({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

export default async function ProfilePage({
  params,
  searchParams,
}: {
  params: Promise<{ workspaceSlug: string; employeeId: string }>;
  searchParams: Promise<{ tab?: string | string[]; directory?: string | string[] }>;
}) {
  const [{ workspaceSlug, employeeId }, query] = await Promise.all([params, searchParams]);
  const context = await requireWorkspace(workspaceSlug);
  if (!isRecordId(employeeId)) notFound();

  const tab = profileTab(query.tab);
  const directory = readDirectoryContext(query.directory);
  const scope = employeeWhere(context, "read");
  const person = await db.employee.findFirst({
    where: { AND: [scope, { id: employeeId }] },
    select: employeeProfile,
  });
  if (!person) notFound();

  const canInvite = hasTenantGrant(context, "invitations", "manage");
  const canManageRoles = hasTenantGrant(context, "role", "manage");
  const [editable, manager, reports, contact, activity, goalsAccess, access] = await Promise.all([
    db.employee.findFirst({
      where: { AND: [employeeWhere(context, "write"), { id: person.id }] },
      select: { id: true },
    }),
    person.managerId && tab !== "contact"
      ? db.employee.findFirst({
          where: { AND: [scope, { id: person.managerId }] },
          select: { id: true, firstName: true, lastName: true },
        })
      : null,
    tab === "employment"
      ? db.employee.findMany({
          where: { AND: [scope, { managerId: person.id }] },
          select: { id: true, firstName: true, lastName: true, jobTitle: true },
          orderBy: [{ firstName: "asc" }, { lastName: "asc" }, { id: "asc" }],
        })
      : [],
    tab === "contact"
      ? db.employee.findFirst({
          where: { AND: [employeeWhere(context, "private"), { id: person.id }] },
          select: { phone: true, personalEmail: true },
        })
      : null,
    tab === "overview" && hasTenantGrant(context, "audit", "read")
      ? db.auditEvent.findMany({
          where: { tenantId: context.tenant.id, entityType: "Employee", entityId: person.id },
          select: { id: true, summary: true, createdAt: true, actor: { select: { name: true } } },
          orderBy: { createdAt: "desc" },
          take: 5,
        })
      : [],
    can(context, "goals", "read")
      ? db.employee.findFirst({
          where: { AND: [moduleEmployeeWhere(context, "goals"), { id: person.id }] },
          select: { id: true },
        })
      : null,
    tab === "overview" && (canInvite || canManageRoles)
      ? db.employee.findFirst({
          where: { AND: [scope, { id: person.id }] },
          select: {
            membership: { select: { id: true, role: { select: { name: true } } } },
            invitation: { select: { email: true, acceptedAt: true, revokedAt: true, expiresAt: true, deliveryStatus: true, updatedAt: true } },
          },
        })
      : null,
  ]);

  const name = `${person.firstName} ${person.lastName}`;
  const directoryPath = `/w/${context.tenant.slug}/people`;
  const recordPath = `${directoryPath}/${person.id}`;
  const adminPath = `/w/${context.tenant.slug}/admin`;
  const hasWorkEmail = Boolean(normalizeEmail(person.workEmail ?? ""));
  const now = new Date();
  const ownRecord = person.id === context.membership.employeeId;
  const selfOnly = seesOnlyOwnRecord(context);
  // Everyone may see who their own manager is, even when they can't browse that person's record.
  const ownManager = !manager && ownRecord && person.managerId && tab !== "contact"
    ? await db.employee.findFirst({ where: { tenantId: context.tenant.id, id: person.managerId }, select: { firstName: true, lastName: true } })
    : null;
  const managerLink = manager
    ? <Link href={employeeHref(`${directoryPath}/${manager.id}`, directory)}>{manager.firstName} {manager.lastName}</Link>
    : ownManager ? `${ownManager.firstName} ${ownManager.lastName}` : person.managerId ? "Restricted" : "Unassigned";

  return (
    <div className="page-stack">
      <header className="page-header">
        <div>
          {!selfOnly && <Link className="breadcrumb" href={directoryHref(directoryPath, directory)}>Employees</Link>}
          <h1>{ownRecord ? "My profile" : "Employee profile"}</h1>
        </div>
        {editable && (
          <Link className="button button-primary" href={employeeHref(`${recordPath}/edit`, directory, tab)}>
            <Pencil size={16} aria-hidden="true" /> Edit employee
          </Link>
        )}
      </header>

      <section className="card employee-profile" aria-label="Employee summary">
        <div className="profile-identity">
          <div className="avatar avatar-large" aria-hidden="true">{person.firstName[0]}{person.lastName[0]}</div>
          <div>
            <p className="eyebrow">{person.employeeNumber}</p>
            <h2>{name}</h2>
            <p className="muted">{person.jobTitle}</p>
          </div>
          <span className={`badge badge-${person.status.toLowerCase().replaceAll("_", "-")}`}>
            {statusNames[person.status]}
          </span>
        </div>
        <ul className="profile-facts">
          <li><Building2 size={16} aria-hidden="true" /> {person.department}</li>
          <li><MapPin size={16} aria-hidden="true" /> {person.location}</li>
          <li><BriefcaseBusiness size={16} aria-hidden="true" /> {person.employmentType ? employmentTypeNames[person.employmentType] : "Not recorded"}</li>
        </ul>
        <nav className="profile-tabs" aria-label="Employee profile sections">
          {tabs.map((item) => (
            <Link
              key={item.id}
              href={employeeHref(recordPath, directory, item.id)}
              aria-current={item.id === tab ? "page" : undefined}
            >
              {item.label}
            </Link>
          ))}
          {goalsAccess && <Link href={`/w/${context.tenant.slug}/goals?employee=${goalsAccess.id}`}>Goals & OKRs</Link>}
          {!selfOnly && <Link href={`${directoryPath}/hierarchy?person=${person.id}${person.status === "INACTIVE" ? "&inactive=1" : ""}`}>Company hierarchy</Link>}
        </nav>
      </section>

      {tab === "overview" && (
        <>
          <section className="card form-section" aria-labelledby="profile-overview">
            <h2 id="profile-overview">Overview</h2>
            <dl className="details-grid">
              <Detail label="Employee ID">{person.employeeNumber}</Detail>
              <Detail label="Start date">{person.startDate ? employeeDate.format(person.startDate) : "Not recorded"}</Detail>
              <Detail label="Manager">{managerLink}</Detail>
              <Detail label="Work email">{person.workEmail ? <a href={`mailto:${person.workEmail}`}>{person.workEmail}</a> : "Not recorded"}</Detail>
            </dl>
          </section>
          {access && (
            <section className="card form-section page-stack" aria-labelledby="workspace-access">
              <div className="section-heading">
                <h2 id="workspace-access">Workspace access</h2>
                {person.status !== "INACTIVE" && access.membership && canManageRoles && (
                  <Link className="button button-secondary" href={`${adminPath}/roles#member-${access.membership.id}`}>Manage role</Link>
                )}
                {person.status !== "INACTIVE" && !access.membership && hasWorkEmail && canInvite && (
                  <Link className="button button-secondary" href={`${adminPath}/invitations?employee=${person.id}#invite-employee`}>
                    {access.invitation ? "Manage invitation" : "Invite employee"}
                  </Link>
                )}
              </div>
              {person.status === "INACTIVE" ? <p>Reactivate this employee before granting workspace access.</p>
                : access.membership ? <p>Has workspace access as <strong>{access.membership.role.name}</strong>.</p>
                : !hasWorkEmail ? <p>Add a valid work email before inviting this employee. {editable && <Link href={employeeHref(`${recordPath}/edit`, directory, tab)}>Edit employee</Link>}</p>
                : access.invitation ? <p>{invitationStatus(access.invitation, person.workEmail, now)} · {invitationDeliveryLabel(access.invitation, now)}</p>
                : <p>Send an invitation to the employee’s work email to set up workspace access.</p>}
            </section>
          )}
          {activity.length > 0 && (
            <section className="card form-section" aria-labelledby="record-activity">
              <h2 id="record-activity">Recent activity</h2>
              <ul className="activity-list">
                {activity.map((event) => (
                  <li key={event.id}>
                    <span>{event.summary}</span>
                    <span className="muted">{event.actor.name} · {employeeDate.format(event.createdAt)}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}

      {tab === "employment" && (
        <>
          <section className="card form-section" aria-labelledby="employment-details">
            <h2 id="employment-details">Employment details</h2>
            <dl className="details-grid">
              <Detail label="Job title">{person.jobTitle}</Detail>
              <Detail label="Department">{person.department}</Detail>
              <Detail label="Location">{person.location}</Detail>
              <Detail label="Manager">{managerLink}</Detail>
              <Detail label="Employment type">{person.employmentType ? employmentTypeNames[person.employmentType] : "Not recorded"}</Detail>
              <Detail label="Start date">{person.startDate ? employeeDate.format(person.startDate) : "Not recorded"}</Detail>
            </dl>
          </section>
          {reports.length > 0 && (
            <section className="card form-section" aria-labelledby="direct-reports">
              <h2 id="direct-reports">Direct reports</h2>
              <ul className="activity-list">
                {reports.map((report) => (
                  <li key={report.id}>
                    <Link href={employeeHref(`${directoryPath}/${report.id}`, directory)}>{report.firstName} {report.lastName}</Link>
                    <span className="muted">{report.jobTitle}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}

      {tab === "contact" && (
        <section className="card form-section" aria-labelledby="contact-details">
          <h2 id="contact-details">Contact details</h2>
          <dl className="details-grid">
            <Detail label="Work email">
              {person.workEmail ? <a className="cell-with-icon" href={`mailto:${person.workEmail}`}><Mail size={16} aria-hidden="true" /> {person.workEmail}</a> : <span>Work email not recorded</span>}
            </Detail>
            {contact && (
              <>
                <Detail label="Personal email">
                  {contact.personalEmail ? <a href={`mailto:${contact.personalEmail}`}>{contact.personalEmail}</a> : "Not provided"}
                </Detail>
                <Detail label="Phone">
                  {contact.phone || "Not provided"}
                </Detail>
              </>
            )}
          </dl>
          {!contact && <p className="muted cell-with-icon"><UserRound size={16} aria-hidden="true" /> Private contact information is restricted.</p>}
        </section>
      )}
    </div>
  );
}
