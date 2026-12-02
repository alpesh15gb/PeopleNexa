import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { hasTenantGrant } from "@/lib/access";
import { requireWorkspace } from "@/lib/auth";
import { db } from "@/lib/db";
import { identityDeliveryMode } from "@/modules/identity/delivery";
import { IdentityForm } from "@/modules/identity/identity-form";
import { entryKey, entryKinds, organizationKind } from "@/modules/identity/organization";
import { addOrganizationEntry, changeOrganizationEntry, saveOrganizationSettings } from "./actions";

export const metadata: Metadata = { title: "Organization settings" };

export default async function OrganizationPage({ params, searchParams }: {
  params: Promise<{ workspaceSlug: string }>;
  searchParams: Promise<{ section?: string | string[] }>;
}) {
  const [{ workspaceSlug }, { section }] = await Promise.all([params, searchParams]);
  const context = await requireWorkspace(workspaceSlug);
  if (!hasTenantGrant(context, "organization", "manage")) notFound();

  const tenantId = context.tenant.id;
  const kinds = Object.keys(entryKinds);
  const kind = typeof section === "string" ? organizationKind(section) ?? "DEPARTMENT" : "DEPARTMENT";
  const field = entryKinds[kind].employeeField;
  const base = `/w/${workspaceSlug}/admin/organization`;
  const canInvite = hasTenantGrant(context, "invitations", "manage");
  const mail = identityDeliveryMode();

  const [settings, entries, employeeValues] = await Promise.all([
    db.organizationSettings.findUnique({ where: { tenantId } }),
    db.organizationEntry.findMany({ where: { tenantId, kind }, orderBy: [{ archivedAt: { sort: "asc", nulls: "first" } }, { name: "asc" }] }),
    db.employee.findMany({
      where: { tenantId },
      select: { department: true, location: true, jobTitle: true },
      distinct: [field],
    }),
  ]);
  const configuredNames = new Set(entries.map((entry) => entry.normalizedName));
  const inherited = [...new Map(employeeValues.map((employee) => [entryKey(employee[field]), employee[field]])).entries()]
    .filter(([key]) => key && !configuredNames.has(key))
    .map(([, name]) => name)
    .sort((first, second) => first.localeCompare(second));

  return (
    <div className="page-stack">
      <header className="page-header"><div><p className="eyebrow">Administration</p><h1>Organization settings</h1><p>Manage your workspace details and employee reference lists.</p></div></header>
      {canInvite && (
        <section className="card form-section page-stack" aria-labelledby="employee-access-setup">
          <div className="section-heading">
            <h2 id="employee-access-setup">Employee access setup</h2>
            <Link className="button button-secondary" href={`/w/${workspaceSlug}/admin/invitations`}>Employee invitations</Link>
          </div>
          {mail === "configured" ? (
            <p><strong>Mail service configured.</strong> Send an invitation to an approved test address and confirm receipt before inviting your team.</p>
          ) : mail === "development" ? (
            <p><strong>Local test mailbox.</strong> Invitation and password reset messages are saved on this computer.</p>
          ) : (
            <p><strong>Mail setup required.</strong> Ask your deployment administrator to configure the mail service so employees can receive invitations and reset links.</p>
          )}
        </section>
      )}
      <section className="card form-section">
        <h2>Workspace details</h2>
        <IdentityForm action={saveOrganizationSettings} submitLabel="Save settings">
          <input type="hidden" name="workspaceSlug" value={workspaceSlug} />
          <input type="hidden" name="version" value={settings?.version ?? 0} />
          <div className="form-grid">
            <label className="field"><span>Display name</span><input name="name" defaultValue={context.tenant.name} maxLength={100} required /></label>
            <label className="field"><span>Legal name</span><input name="legalName" defaultValue={settings?.legalName ?? ""} maxLength={160} /></label>
            <label className="field"><span>Timezone</span>
              <input name="timeZone" defaultValue={settings?.timeZone ?? "UTC"} list="organization-timezones" maxLength={80} required />
              <datalist id="organization-timezones">{["UTC", "Asia/Kolkata", "Europe/London", "America/New_York", "America/Toronto", "America/Los_Angeles", "Asia/Singapore", "Australia/Sydney"].map((zone) => <option key={zone} value={zone} />)}</datalist>
            </label>
            <label className="field"><span>Contact email</span><input name="contactEmail" type="email" defaultValue={settings?.contactEmail ?? ""} maxLength={254} /></label>
          </div>
        </IdentityForm>
      </section>
      <section className="card form-section page-stack">
        <div><h2>Employee reference lists</h2><p className="muted">Manage the names used for people records.</p></div>
        <form action={base} className="role-assignment">
          <label className="field"><span>Reference list</span>
            <select name="section" defaultValue={kind}>{kinds.map((item) => {
              const option = organizationKind(item)!;
              return <option key={option} value={option}>{entryKinds[option].label}</option>;
            })}</select>
          </label>
          <button className="button button-secondary" type="submit">Show list</button>
        </form>
        <IdentityForm action={addOrganizationEntry} submitLabel={`Add ${entryKinds[kind].singular.toLowerCase()}`} compact>
          <input type="hidden" name="workspaceSlug" value={workspaceSlug} />
          <input type="hidden" name="kind" value={kind} />
          <label className="field"><span>{entryKinds[kind].singular} name</span><input name="name" maxLength={100} required /></label>
        </IdentityForm>
        {entries.length || inherited.length ? (
          <div className="table-wrap">
            <table className="data-table">
              <thead><tr><th scope="col">Name</th><th scope="col">Status</th><th scope="col">Manage</th></tr></thead>
              <tbody>
                {entries.map((entry) => (
                  <tr key={entry.id}>
                    <td><strong>{entry.name}</strong></td>
                    <td><span className={entry.archivedAt ? "badge badge-inactive" : "badge badge-active"}>{entry.archivedAt ? "Archived" : "Active"}</span></td>
                    <td>
                      {!entry.archivedAt && (
                        <IdentityForm action={changeOrganizationEntry} submitLabel="Rename" compact>
                          <input type="hidden" name="operation" value="rename" />
                          <input type="hidden" name="workspaceSlug" value={workspaceSlug} />
                          <input type="hidden" name="id" value={entry.id} />
                          <input type="hidden" name="version" value={entry.version} />
                          <label className="field"><span className="sr-only">New name for {entry.name}</span><input name="name" defaultValue={entry.name} maxLength={100} required /></label>
                        </IdentityForm>
                      )}
                      <IdentityForm action={changeOrganizationEntry} submitLabel={entry.archivedAt ? "Restore" : "Archive"} compact>
                        <input type="hidden" name="operation" value={entry.archivedAt ? "restore" : "archive"} />
                        <input type="hidden" name="workspaceSlug" value={workspaceSlug} />
                        <input type="hidden" name="id" value={entry.id} />
                        <input type="hidden" name="version" value={entry.version} />
                      </IdentityForm>
                    </td>
                  </tr>
                ))}
                {inherited.map((name) => (
                  <tr key={name}>
                    <td><strong>{name}</strong></td>
                    <td><span className="badge">From employee records</span></td>
                    <td>
                      <IdentityForm action={addOrganizationEntry} submitLabel="Add to reference list" compact>
                        <input type="hidden" name="workspaceSlug" value={workspaceSlug} />
                        <input type="hidden" name="kind" value={kind} />
                        <input type="hidden" name="name" value={name} />
                      </IdentityForm>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <p className="muted">There are no entries in this list.</p>}
      </section>
    </div>
  );
}
