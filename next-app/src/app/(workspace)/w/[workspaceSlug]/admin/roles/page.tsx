import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { hasTenantGrant, legacyLocationManagerRoleKey } from "@/lib/access";
import { requireWorkspace } from "@/lib/auth";
import { db } from "@/lib/db";

import { RoleAssignment } from "./role-assignment";
import { isCustomRole, capabilityName, scopeLabels } from "./role-policy";

export const metadata: Metadata = { title: "Roles" };

export default async function RolesPage({ params }: { params: Promise<{ workspaceSlug: string }> }) {
  const { workspaceSlug } = await params;
  const workspace = await requireWorkspace(workspaceSlug);
  if (!hasTenantGrant(workspace, "role", "manage")) notFound();

  const [roles, members] = await Promise.all([
    db.role.findMany({
      where: { tenantId: workspace.tenant.id },
      select: {
        id: true,
        key: true,
        name: true,
        description: true,
        grants: {
          orderBy: [{ resource: "asc" }, { action: "asc" }, { scope: "asc" }],
          select: { resource: true, action: true, scope: true },
        },
        _count: { select: { memberships: true } },
      },
      orderBy: { name: "asc" },
    }),
    db.membership.findMany({
      where: { tenantId: workspace.tenant.id },
      select: { id: true, roleId: true, user: { select: { name: true, email: true } } },
      orderBy: [{ user: { name: "asc" } }, { id: "asc" }],
    }),
  ]);

  const roleOptions = roles.map(({ id, key, name }) => ({ id, key, name }));
  const rolesPath = `/w/${workspaceSlug}/admin/roles`;
  return (
    <div className="page-stack">
      <header className="page-header">
        <div>
          <h1>Workspace roles</h1>
          <p>Review what each role can access and assign roles to workspace members.</p>
        </div>
        <Link className="button button-primary" href={`${rolesPath}/new`}>Create custom role</Link>
      </header>

      <div className="role-grid">
        {roles.map((role) => {
          const grants = new Map<string, string[]>();
          for (const grant of role.grants) {
            const { resource, scope } = grant;
            const capability = [capabilityName(grant), resource.charAt(0).toUpperCase() + resource.slice(1)].join(" · ");
            const scopes = grants.get(capability) ?? [];
            grants.set(capability, [...scopes, scopeLabels[scope]]);
          }
          const custom = isCustomRole(role.key);

          return (
            <section className="card role-card" key={role.id}>
              <h2>{role.name}</h2>
              <p>{role.description}</p>
              <p>{role._count.memberships} {role._count.memberships === 1 ? "member" : "members"}</p>
              <details>
                <summary>View permissions</summary>
                {grants.size ? (
                  <ul className="role-grants">
                    {[...grants].map(([capability, scopes]) => (
                      <li key={capability}>
                        <span>{capability}</span>
                        <span>{scopes.join(" and ")}</span>
                      </li>
                    ))}
                  </ul>
                ) : <p className="muted">This role has no permissions.</p>}
              </details>
              {custom && <Link className="button button-secondary" href={`${rolesPath}/${role.id}/edit`}>Edit role</Link>}
            </section>
          );
        })}
      </div>

      <section className="card" aria-labelledby="members-title">
        <div className="section-heading">
          <div>
            <h2 id="members-title">Workspace members</h2>
            <p>Role changes take effect on the member’s next request.</p>
          </div>
        </div>
        <div className="table-wrap">
          <table className="data-table">
            <thead><tr><th scope="col">Member</th><th scope="col">Assigned role</th></tr></thead>
            <tbody>
              {members.map((member) => (
                <tr key={member.id} id={`member-${member.id}`}>
                  <td>
                    <strong>{member.user.name}</strong>
                    <div>{member.user.email}</div>
                  </td>
                  <td>
                    <RoleAssignment
                      workspaceSlug={workspaceSlug}
                      membershipId={member.id}
                      memberName={member.user.name}
                      currentRoleId={member.roleId}
                      roles={roleOptions.filter((role) => role.key !== legacyLocationManagerRoleKey || role.id === member.roleId)}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
