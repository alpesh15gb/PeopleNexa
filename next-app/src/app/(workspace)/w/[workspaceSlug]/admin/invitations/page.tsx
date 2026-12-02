import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { can, employeeWhere, hasTenantGrant } from "@/lib/access";
import { requireWorkspace } from "@/lib/auth";
import { db } from "@/lib/db";
import { identityDeliveryMode } from "@/modules/identity/delivery";
import { IdentityForm } from "@/modules/identity/identity-form";
import { invitationDeliveryLabel, invitationStatus } from "@/modules/identity/invitation-copy";
import { InvitationRoleField } from "@/modules/identity/invitation-role-field";
import { canInviteRole } from "@/modules/identity/invitations";
import { normalizeEmail, uuidPattern } from "@/modules/identity/validation";
import { issueInvitation, revokeInvitation } from "./actions";

export const metadata: Metadata = { title: "Employee invitations" };

const dateFormat = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeZone: "UTC" });

const invitationSelect = {
  id: true, email: true, acceptedAt: true, revokedAt: true, expiresAt: true,
  updatedAt: true, deliveryStatus: true, roleId: true, role: { select: { name: true } },
} as const;

export default async function InvitationsPage({ params, searchParams }: {
  params: Promise<{ workspaceSlug: string }>;
  searchParams: Promise<{ q?: string | string[]; employee?: string | string[] }>;
}) {
  const [{ workspaceSlug }, { q, employee }] = await Promise.all([params, searchParams]);
  const context = await requireWorkspace(workspaceSlug);
  if (!hasTenantGrant(context, "invitations", "manage")) notFound();

  const query = typeof q === "string" ? q.trim().slice(0, 100) : "";
  const employeeId = typeof employee === "string" && uuidPattern.test(employee) ? employee : null;
  const tenantId = context.tenant.id;
  const canAssignRole = hasTenantGrant(context, "role", "manage");
  const eligible = { tenantId, membership: null, workEmail: { not: null }, status: { not: "INACTIVE" as const } };
  const employeeSelect = { id: true, firstName: true, lastName: true, workEmail: true } as const;
  const [candidateRoles, employees, invitations, selectedEmployee, editable] = await Promise.all([
    db.role.findMany({
      where: { tenantId, key: canAssignRole ? { not: "ADMIN" } : { equals: "EMPLOYEE" } },
      select: { id: true, key: true, name: true, description: true, grants: { select: { resource: true, action: true, scope: true } } },
      orderBy: { name: "asc" },
    }),
    db.employee.findMany({
      where: {
        ...eligible,
        ...(query ? { AND: query.split(/\s+/).slice(0, 6).map((term) => ({
          OR: ["firstName", "lastName", "workEmail", "employeeNumber"].map((field) => ({
            [field]: { contains: term, mode: "insensitive" as const },
          })),
        })) } : {}),
      },
      select: employeeSelect,
      orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
      take: 250,
    }),
    db.employeeInvitation.findMany({
      where: { tenantId },
      select: {
        ...invitationSelect,
        employee: { select: { ...employeeSelect, status: true, membership: { select: { id: true } } } },
      },
      orderBy: { updatedAt: "desc" },
      take: 100,
    }),
    employeeId ? db.employee.findFirst({
      where: { tenantId, id: employeeId },
      select: {
        ...employeeSelect, status: true, membership: { select: { id: true, role: { select: { name: true } } } },
        invitation: { select: invitationSelect },
      },
    }) : null,
    employeeId ? db.employee.findFirst({
      where: { id: employeeId, AND: [employeeWhere(context, "read"), employeeWhere(context, "write")] },
      select: { id: true },
    }) : null,
  ]);
  const roles = candidateRoles.filter((role) => canInviteRole(context.membership.role.grants, role))
    .map(({ id, key, name, description }) => ({ id, key, name, description }));
  const employeeOptions = employees.filter((option) => normalizeEmail(option.workEmail ?? ""));
  const selection = selectedEmployee?.invitation;
  const defaultRoleId = roles.find(({ id }) => id === selection?.roleId)?.id ?? roles.find(({ key }) => key === "EMPLOYEE")?.id ?? "";
  const now = new Date();
  const selectionStatus = selection && invitationStatus(selection, selectedEmployee?.workEmail ?? null, now);
  const canIssue = selectedEmployee
    ? selectedEmployee.status !== "INACTIVE" && !selectedEmployee.membership && !selection?.acceptedAt && normalizeEmail(selectedEmployee.workEmail ?? "")
    : employeeOptions.length > 0;
  const delivery = identityDeliveryMode();
  const base = `/w/${workspaceSlug}`;
  const invitationsPath = `${base}/admin/invitations`;
  const hierarchyHref = can(context, "employee", "read")
    ? selectedEmployee ? `${base}/people/hierarchy?person=${selectedEmployee.id}` : `${base}/people/hierarchy`
    : undefined;

  return (
    <div className="page-stack">
      <header className="page-header"><div><p className="eyebrow">Administration</p><h1>Employee invitations</h1><p>Give employees access to this workspace through their work email.</p></div></header>
      <section className="card form-section page-stack" id="invite-employee">
        <div className="section-heading">
          <h2>{selection && canIssue ? "Send a replacement link" : "Invite an employee"}</h2>
          {selectedEmployee && <Link href={invitationsPath}>Choose another employee</Link>}
        </div>
        {selectedEmployee ? (
          <div>
            <strong>{selectedEmployee.firstName} {selectedEmployee.lastName}</strong>
            {selectedEmployee.workEmail && <span className="cell-meta muted">{selectedEmployee.workEmail}</span>}
          </div>
        ) : (
          <form action={invitationsPath} className="role-assignment">
            <label className="field"><span>Find an employee</span><input name="q" type="search" defaultValue={query} placeholder="Name, email, or employee ID" maxLength={100} /></label>
            <button className="button button-secondary" type="submit">Search</button>
          </form>
        )}
        {employee !== undefined && !selectedEmployee && <p role="status">This employee could not be found. <Link href={invitationsPath}>Choose another employee</Link>.</p>}
        {selectedEmployee?.status === "INACTIVE" ? <p>Reactivate this employee before inviting them.</p>
          : selectedEmployee?.membership ? <p>Already has workspace access as <strong>{selectedEmployee.membership.role.name}</strong>. {canAssignRole && <Link href={`${base}/admin/roles#member-${selectedEmployee.membership.id}`}>Manage role</Link>}</p>
          : selection?.acceptedAt ? <p>This invitation was already accepted. Ask a workspace administrator to review this employee’s access.</p>
          : selectedEmployee && !normalizeEmail(selectedEmployee.workEmail ?? "") ? <p>Add a valid work email before inviting this employee. {editable && <Link href={`${base}/people/${editable.id}/edit`}>Edit employee</Link>}</p>
          : !selectedEmployee && !employeeOptions.length ? <p className="muted">No matching employees are available to invite. <Link href={`${base}/people`}>Open the employee directory</Link>.</p> : null}
        {canIssue && (delivery === "unavailable" ? (
          <p className="form-error">An administrator must configure the mail service before invitations can be sent.</p>
        ) : roles.length ? (
          <>
            {delivery === "development" && <p className="muted">Local testing is enabled. This workspace uses the test mailbox for invitations.</p>}
            {selection && <p className="muted">{selectionStatus} · {invitationDeliveryLabel(selection, now)}. Sending a replacement makes the previous link invalid.</p>}
            <IdentityForm key={`${selectedEmployee?.id ?? "employee-picker"}-${query}`} action={issueInvitation} submitLabel={selection ? "Send replacement link" : "Send invitation"}>
              <input type="hidden" name="workspaceSlug" value={workspaceSlug} />
              <div className="form-grid">
                {selectedEmployee ? <input type="hidden" name="employeeId" value={selectedEmployee.id} /> : (
                  <label className="field"><span>Employee</span>
                    <select name="employeeId" defaultValue={employeeOptions.length === 1 ? employeeOptions[0].id : ""} required>
                      <option value="" disabled>Choose an employee</option>
                      {employeeOptions.map((option) => <option key={option.id} value={option.id}>{option.firstName} {option.lastName} · {option.workEmail}</option>)}
                    </select>
                  </label>
                )}
                <InvitationRoleField defaultRoleId={defaultRoleId} hierarchyHref={hierarchyHref} roles={roles} />
              </div>
            </IdentityForm>
          </>
        ) : <p>Ask your workspace administrator for permission to assign a role.</p>)}
      </section>
      <section className="card form-section">
        <h2>Recent invitations</h2>
        {invitations.length ? (
          <div className="table-wrap">
            <table className="data-table">
              <thead><tr><th scope="col">Employee</th><th scope="col">Role</th><th scope="col">Expires</th><th scope="col">Invitation status</th><th scope="col">Delivery</th><th scope="col">Actions</th></tr></thead>
              <tbody>{invitations.map((invitation) => {
                const status = invitationStatus(invitation, invitation.employee.workEmail, now);
                const canReplace = delivery !== "unavailable" && status !== "Accepted" && invitation.employee.status !== "INACTIVE"
                  && !invitation.employee.membership && normalizeEmail(invitation.employee.workEmail ?? "");
                return (
                  <tr key={invitation.id}>
                    <td><strong>{invitation.employee.firstName} {invitation.employee.lastName}</strong><span className="cell-meta muted">{invitation.email}</span></td>
                    <td>{invitation.role.name}</td>
                    <td>{dateFormat.format(invitation.expiresAt)}</td>
                    <td><span className={status === "Accepted" ? "badge badge-active" : "badge"}>{status}</span></td>
                    <td>{invitationDeliveryLabel(invitation, now)}</td>
                    <td>
                      <div className="role-assignment">
                        {canReplace && <Link className="button button-secondary" href={`${invitationsPath}?employee=${invitation.employee.id}#invite-employee`}>Replace link</Link>}
                        {(status === "Awaiting acceptance" || status === "Email changed") && (
                          <IdentityForm action={revokeInvitation} submitLabel="Revoke" compact>
                            <input type="hidden" name="workspaceSlug" value={workspaceSlug} />
                            <input type="hidden" name="invitationId" value={invitation.id} />
                          </IdentityForm>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}</tbody>
            </table>
          </div>
        ) : <p className="muted">Invitations will appear here after you issue them.</p>}
      </section>
    </div>
  );
}
