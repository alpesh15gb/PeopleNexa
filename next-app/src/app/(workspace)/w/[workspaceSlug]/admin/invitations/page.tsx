import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { hasTenantGrant } from "@/lib/access";
import { requireWorkspace } from "@/lib/auth";
import { db } from "@/lib/db";
import { identityDeliveryMode } from "@/modules/identity/delivery";
import { IdentityForm } from "@/modules/identity/identity-form";
import { canInviteRole } from "@/modules/identity/invitations";
import { uuidPattern } from "@/modules/identity/validation";
import { issueInvitation, revokeInvitation } from "./actions";

export const metadata: Metadata = { title: "Employee invitations" };

const dateFormat = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeZone: "UTC" });

function statusOf(invitation: { acceptedAt: Date | null; revokedAt: Date | null; expiresAt: Date }, now: Date) {
  if (invitation.acceptedAt) return "Accepted";
  if (invitation.revokedAt) return "Revoked";
  return invitation.expiresAt > now ? "Pending" : "Expired";
}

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
  const [candidateRoles, employees, invitations, selectedEmployee] = await Promise.all([
    db.role.findMany({
      where: { tenantId, key: canAssignRole ? { not: "ADMIN" } : { equals: "EMPLOYEE" } },
      select: { id: true, key: true, name: true, grants: { select: { resource: true, action: true, scope: true } } },
      orderBy: { name: "asc" },
    }),
    db.employee.findMany({
      where: {
        ...eligible,
        ...(query ? { OR: ["firstName", "lastName", "workEmail", "employeeNumber"].map((field) => ({
          [field]: { contains: query, mode: "insensitive" as const },
        })) } : {}),
      },
      select: employeeSelect,
      orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
      take: 250,
    }),
    db.employeeInvitation.findMany({
      where: { tenantId },
      select: { id: true, email: true, acceptedAt: true, revokedAt: true, expiresAt: true, role: { select: { name: true } }, employee: { select: { firstName: true, lastName: true } } },
      orderBy: { updatedAt: "desc" },
      take: 100,
    }),
    employeeId ? db.employee.findFirst({ where: { ...eligible, id: employeeId }, select: employeeSelect }) : null,
  ]);
  const roles = candidateRoles.filter((role) => canInviteRole(context.membership.role.grants, role));
  const employeeOptions = selectedEmployee
    ? [selectedEmployee, ...employees.filter(({ id }) => id !== selectedEmployee.id)]
    : employees;
  const now = new Date();
  const delivery = identityDeliveryMode();
  const base = `/w/${workspaceSlug}`;

  return (
    <div className="page-stack">
      <header className="page-header"><div><p className="eyebrow">Administration</p><h1>Employee invitations</h1><p>Give employees access to this workspace through their work email.</p></div></header>
      <section className="card form-section page-stack">
        <h2>Invite an employee</h2>
        {employee !== undefined && !selectedEmployee && <p className="muted" role="status">This employee is unavailable to invite. You can search for another employee.</p>}
        {delivery === "unavailable" ? <p className="form-error">Email delivery needs configuration before invitations can be sent.</p> : (
          <>
            {delivery === "development" && <p className="muted">Development invitations are saved to the local mail folder.</p>}
            <form action={`${base}/admin/invitations`} className="role-assignment">
              {selectedEmployee && <input type="hidden" name="employee" value={selectedEmployee.id} />}
              <label className="field"><span>Find an employee</span><input name="q" type="search" defaultValue={query} placeholder="Name, email, or employee ID" maxLength={100} /></label>
              <button className="button button-secondary" type="submit">Search</button>
            </form>
            {employeeOptions.length && roles.length ? (
              <IdentityForm key={selectedEmployee?.id ?? "employee-picker"} action={issueInvitation} submitLabel="Send invitation">
                <input type="hidden" name="workspaceSlug" value={workspaceSlug} />
                <div className="form-grid">
                  <label className="field"><span>Employee</span>
                    <select name="employeeId" defaultValue={selectedEmployee?.id ?? ""} required>
                      <option value="" disabled>Choose an employee</option>
                      {employeeOptions.map((option) => <option key={option.id} value={option.id}>{option.firstName} {option.lastName} · {option.workEmail}</option>)}
                    </select>
                  </label>
                  <label className="field"><span>Workspace role</span>
                    <select name="roleId" defaultValue={selectedEmployee ? "" : roles.find(({ key }) => key === "EMPLOYEE")?.id ?? ""} required>
                      <option value="" disabled>Choose a role</option>
                      {roles.map((role) => <option key={role.id} value={role.id}>{role.name}</option>)}
                    </select>
                  </label>
                </div>
              </IdentityForm>
            ) : <p className="muted">No matching employees are available to invite. <Link href={`${base}/people`}>Open the employee directory</Link>.</p>}
          </>
        )}
      </section>
      <section className="card form-section">
        <h2>Recent invitations</h2>
        {invitations.length ? (
          <div className="table-wrap">
            <table className="data-table">
              <thead><tr><th scope="col">Employee</th><th scope="col">Role</th><th scope="col">Expires</th><th scope="col">Status</th><th scope="col">Actions</th></tr></thead>
              <tbody>{invitations.map((invitation) => {
                const status = statusOf(invitation, now);
                return (
                  <tr key={invitation.id}>
                    <td><strong>{invitation.employee.firstName} {invitation.employee.lastName}</strong><span className="cell-meta muted">{invitation.email}</span></td>
                    <td>{invitation.role.name}</td>
                    <td>{dateFormat.format(invitation.expiresAt)}</td>
                    <td><span className={status === "Accepted" ? "badge badge-active" : "badge"}>{status}</span></td>
                    <td>{status === "Pending" && (
                      <IdentityForm action={revokeInvitation} submitLabel="Revoke" compact>
                        <input type="hidden" name="workspaceSlug" value={workspaceSlug} />
                        <input type="hidden" name="invitationId" value={invitation.id} />
                      </IdentityForm>
                    )}</td>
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
