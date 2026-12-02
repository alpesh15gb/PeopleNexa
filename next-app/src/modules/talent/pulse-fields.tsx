"use client";

import { useState } from "react";
import { Select, Textbox } from "./ui";

export function PulseFields({ team, canAssignManager, today }: { team: boolean; canAssignManager: boolean; today: string }) {
  const [shared, setShared] = useState(true);
  return <div className="page-stack">
    {team ? <label className="field">Who can see this?
      <select name="visibility" value={shared ? "SHARED" : "SUPERVISORS"} onChange={(event) => setShared(event.target.value === "SHARED")}>
        <option value="SHARED">Employee, authorized managers and HR</option>
        <option value="SUPERVISORS">Authorized managers and HR</option>
      </select>
    </label> : <p className="muted">Your authorized managers and HR can see this check-in.</p>}
    <Textbox name="wins" label="What went well?" required={false} maxLength={1500} />
    <Textbox name="support needed" label="Blockers or support needed" required={false} maxLength={1500} />
    {shared && <details>
      <summary>Add a follow-up (optional)</summary>
      <div className="page-stack">
        <Textbox name="follow-up" label="Follow-up action" required={false} maxLength={500} />
        <div className="form-grid">
          <Select name="follow-up owner" label="Follow-up owner" required={false} values={[
            { value: "EMPLOYEE", label: team ? "Employee" : "Me" },
            ...(canAssignManager ? [{ value: "MANAGER", label: "Reporting manager" }] : []),
          ]} />
          <label className="field">Follow-up due date<input name="follow-up due date" type="date" min={today} /></label>
        </div>
      </div>
    </details>}
  </div>;
}
