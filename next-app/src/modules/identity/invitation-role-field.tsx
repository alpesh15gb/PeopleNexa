"use client";

import { useState } from "react";
import Link from "next/link";
import { invitationRoleDescription } from "./invitation-copy";

export function InvitationRoleField({ defaultRoleId, roles, hierarchyHref }: {
  defaultRoleId: string;
  roles: { id: string; key: string; name: string; description: string }[];
  hierarchyHref?: string;
}) {
  const [roleId, setRoleId] = useState(defaultRoleId);
  const role = roles.find(({ id }) => id === roleId);
  return (
    <div className="field">
      <label htmlFor="invite-role">Workspace role</label>
      <select id="invite-role" name="roleId" value={roleId} required onChange={(event) => setRoleId(event.target.value)} aria-describedby="invite-role-help">
        <option value="" disabled>Choose a role</option>
        {roles.map((option) => <option key={option.id} value={option.id}>{option.name}</option>)}
      </select>
      <small id="invite-role-help">
        {role ? invitationRoleDescription(role.key) ?? role.description : "Choose the access this employee will need."}
        {role?.key === "MANAGER" && hierarchyHref && <> Set direct reports in <Link href={hierarchyHref}>Company hierarchy</Link>.</>}
      </small>
    </div>
  );
}
