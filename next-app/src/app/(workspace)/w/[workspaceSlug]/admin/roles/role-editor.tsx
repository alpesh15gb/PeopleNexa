import Link from "next/link";
import { IdentityForm } from "@/modules/identity/identity-form";
import { capabilityKey, capabilityName, roleFingerprint, scopeLabels, type RoleCapability } from "./role-policy";
import { saveRolePolicy } from "./role-editor-actions";
import styles from "./role-editor.module.css";

const resourceLabels: Record<string, string> = {
  employee: "Employees",
  requests: "Request Desk",
  recruiting: "Recruitment",
  time: "Time Tracking",
  pulse: "Performance Pulse",
  voice: "Employee Voice",
  apps: "App Builder",
};

type EditableRole = {
  id: string;
  name: string;
  description: string;
  grants: RoleCapability[];
};

export function RoleEditor({ workspaceSlug, capabilities, role }: {
  workspaceSlug: string;
  capabilities: RoleCapability[];
  role?: EditableRole;
}) {
  const rolesPath = `/w/${workspaceSlug}/admin/roles`;
  const selected = new Set(role?.grants.map(capabilityKey));
  const groups = new Map<string, RoleCapability[]>();
  for (const capability of capabilities) {
    const entries = groups.get(capability.resource) ?? [];
    entries.push(capability);
    groups.set(capability.resource, entries);
  }

  return (
    <div className="page-stack">
      <header className="page-header">
        <div>
          <Link className="breadcrumb" href={rolesPath}>Workspace roles</Link>
          <h1>{role ? "Edit custom role" : "Create custom role"}</h1>
          <p>Choose which workspace areas this role can use and which records it can access.</p>
        </div>
      </header>
      <section className="card form-section">
        <IdentityForm action={saveRolePolicy} submitLabel={role ? "Save role" : "Create role"}>
          <input type="hidden" name="workspaceSlug" value={workspaceSlug} />
          {role && (
            <>
              <input type="hidden" name="roleId" value={role.id} />
              <input type="hidden" name="expectedPolicy" value={roleFingerprint(role)} />
            </>
          )}
          <div className="form-grid">
            <label className="field"><span>Role name</span><input name="name" required maxLength={80} defaultValue={role?.name ?? ""} /></label>
            <label className="field"><span>Description</span><input name="description" maxLength={250} defaultValue={role?.description ?? ""} /></label>
          </div>
          <div>
            <h2>Permissions</h2>
            <div className={styles.permissionList}>
              {[...groups].map(([resource, grants]) => (
                <details
                  className={styles.permissionGroup}
                  key={resource}
                  open={resource === "employee" || grants.some((grant) => selected.has(capabilityKey(grant)))}
                >
                  <summary>{resourceLabels[resource] ?? `${resource.charAt(0).toUpperCase()}${resource.slice(1)}`}</summary>
                  <fieldset className={styles.permissionGrid}>
                    <legend className="sr-only">{resourceLabels[resource] ?? resource} permissions</legend>
                    {grants.map((grant) => {
                      const key = capabilityKey(grant);
                      return (
                        <label className={styles.permission} key={key}>
                          <input type="checkbox" name="grants" value={key} defaultChecked={selected.has(key)} />
                          <span>{capabilityName(grant)} <small>{scopeLabels[grant.scope]}</small></span>
                        </label>
                      );
                    })}
                  </fieldset>
                </details>
              ))}
              {!groups.size && <p className="muted">There are no permissions available to delegate.</p>}
            </div>
          </div>
        </IdentityForm>
      </section>
    </div>
  );
}
