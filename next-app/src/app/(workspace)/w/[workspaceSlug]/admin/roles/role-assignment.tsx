"use client";

import { useActionState } from "react";

import { changeMemberRole, type RoleAssignmentState } from "./actions";

const initialState: RoleAssignmentState = {};

export function RoleAssignment({
  workspaceSlug,
  membershipId,
  memberName,
  currentRoleId,
  roles,
}: {
  workspaceSlug: string;
  membershipId: string;
  memberName: string;
  currentRoleId: string;
  roles: { id: string; name: string }[];
}) {
  const [state, action, pending] = useActionState(changeMemberRole, initialState);

  return (
    <form className="role-assignment" action={action}>
      <input type="hidden" name="workspaceSlug" value={workspaceSlug} />
      <input type="hidden" name="membershipId" value={membershipId} />
      <input type="hidden" name="expectedRoleId" value={currentRoleId} />
      <select
        aria-label={`Role for ${memberName}`}
        name="roleId"
        defaultValue={currentRoleId}
        key={currentRoleId}
        disabled={pending}
      >
        {roles.map((role) => <option key={role.id} value={role.id}>{role.name}</option>)}
      </select>
      <button className="button button-secondary" type="submit" disabled={pending}>
        {pending ? "Saving…" : "Save"}
      </button>
      {state.error ? (
        <p className="role-feedback form-error" role="alert">{state.error}</p>
      ) : state.message ? (
        <p className="role-feedback" role="status">{state.message}</p>
      ) : null}
    </form>
  );
}
