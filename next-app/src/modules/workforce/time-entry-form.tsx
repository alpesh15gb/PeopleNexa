"use client";

import { useActionState, useId } from "react";
import type { TimeEntryFields, TimeEntryFormResult } from "./timesheet-entries";

export function TimeEntryForm({ action, initial, editing, earliestDate, latestDate, projects }: {
  action: (previous: TimeEntryFormResult, form: FormData) => Promise<TimeEntryFormResult>;
  initial: TimeEntryFields;
  editing: boolean;
  earliestDate: string;
  latestDate: string;
  projects: { id: string; name: string; active: boolean }[];
}) {
  const [state, submit, pending] = useActionState(action, {});
  const id = useId();
  const values = state.fields ?? initial;

  return <form action={submit}>
    {/* Remount fields with the action's values after React resets the submitted form. */}
    <div className="form-grid" key={state.attempt ?? 0}>
      <div className="field">
        <label htmlFor={`${id}-date`}>Date</label>
        <input id={`${id}-date`} name="date" type="date" min={earliestDate} max={latestDate} defaultValue={values.date} required />
      </div>
      <div className="field">
        <label htmlFor={`${id}-project`}>Project</label>
        <select id={`${id}-project`} name="projectId" defaultValue={values.projectId}>
          <option value="">Common activity</option>
          {projects.map((project) => <option key={project.id} value={project.id}>{project.name}{project.active ? "" : " (archived)"}</option>)}
        </select>
      </div>
      <div className="field">
        <label htmlFor={`${id}-activity`}>Activity</label>
        <input id={`${id}-activity`} name="activity" maxLength={120} defaultValue={values.activity} required />
      </div>
      <div className="field">
        <label htmlFor={`${id}-comment`}>Comment</label>
        <textarea id={`${id}-comment`} name="comment" rows={2} maxLength={1000} defaultValue={values.comment} />
      </div>
      <div className="field">
        <label htmlFor={`${id}-hours`}>Hours</label>
        <input id={`${id}-hours`} name="hours" type="number" inputMode="numeric" min="0" max="24" step="1" placeholder="0" defaultValue={values.hours} />
      </div>
      <div className="field">
        <label htmlFor={`${id}-minutes`}>Minutes</label>
        <input id={`${id}-minutes`} name="remainingMinutes" type="number" inputMode="numeric" min="0" max="59" step="1" placeholder="0" defaultValue={values.remainingMinutes} />
      </div>
    </div>
    <div className="form-actions">
      <button type="submit" className="button button-primary" disabled={pending}>
        {pending ? "Saving…" : editing ? "Save changes" : "Save time entry"}
      </button>
    </div>
    {state.error && <p className="form-error" role="alert">{state.error}</p>}
    {state.message && <p className="form-success" role="status">{state.message}</p>}
  </form>;
}
