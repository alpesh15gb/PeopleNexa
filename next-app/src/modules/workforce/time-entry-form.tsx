"use client";

import { useActionState, useState } from "react";
import { breakChoices, formatClock, formatDuration, parseClock, shiftPresets, spanMinutes } from "./clock";
import type { TimeEntryFields, TimeEntryFormResult } from "./timesheet-entries";

export type TimeEntryDay = { value: string; weekday: string; date: string; future: boolean; recorded: number };

export function TimeEntryForm(props: {
  action: (previous: TimeEntryFormResult, form: FormData) => Promise<TimeEntryFormResult>;
  initial: TimeEntryFields;
  editing: boolean;
  days: TimeEntryDay[];
  projects: { id: string; name: string; active: boolean }[];
}) {
  const [state, submit, pending] = useActionState(props.action, {});
  const values = state.fields ?? props.initial;
  return <form action={submit} className="time-entry-form">
    {/* Remount the fields after each attempt so they show the action's values (kept on error, fresh after a save). */}
    <EntryFields key={`${state.attempt ?? 0}:${props.initial.date}`} {...props} values={values} pending={pending} />
    {state.error && <p className="form-error" role="alert">{state.error}</p>}
    {state.message && <p className="form-success" role="status">{state.message}</p>}
  </form>;
}

function EntryFields({ values, editing, days, projects, pending }: {
  values: TimeEntryFields; editing: boolean; days: TimeEntryDay[]; projects: { id: string; name: string; active: boolean }[]; pending: boolean;
}) {
  const hoursOnly = !values.startTime && (Boolean(values.hours) || Boolean(values.remainingMinutes));
  const [selected, setSelected] = useState<string[]>(values.date ? values.date.split(",").filter(Boolean) : []);
  const [mode, setMode] = useState<"times" | "hours">(hoursOnly ? "hours" : "times");
  const [start, setStart] = useState(values.startTime || "09:00");
  const [end, setEnd] = useState(values.endTime || "18:00");
  const [breakMinutes, setBreakMinutes] = useState(values.breakMinutes ? Number(values.breakMinutes) : 60);

  const open = days.filter((day) => !day.future);
  const weekdays = open.slice(0, 5).filter((day) => !day.recorded).map((day) => day.value);
  const from = parseClock(start);
  const to = parseClock(end);
  const span = from !== null && to !== null && from !== to ? spanMinutes(from, to) : null;
  const worked = span === null ? null : span - breakMinutes;
  const overnight = from !== null && to !== null && to < from;
  const toggle = (value: string) => setSelected((current) => editing ? [value]
    : current.includes(value) ? current.filter((item) => item !== value) : [...current, value]);
  const activePreset = shiftPresets.find((preset) => preset.start === start && preset.end === end && preset.breakMinutes === breakMinutes);
  const invalidTimes = mode === "times" && (worked === null || worked <= 0);

  return <>
    <fieldset className="time-step">
      <legend><span className="step-number">1</span> {editing ? "Which day?" : "Which days did you work?"}</legend>
      <div className="day-picker" role="group">
        {days.map((day) => (
          <label key={day.value} className={`day-chip${selected.includes(day.value) ? " is-selected" : ""}${day.future ? " is-disabled" : ""}`}>
            <input type="checkbox" name="date" value={day.value} disabled={day.future}
              checked={selected.includes(day.value)} onChange={() => toggle(day.value)} />
            <strong>{day.weekday}</strong>
            <small>{day.date}</small>
            <small className="day-chip-state">{day.future ? "Upcoming" : day.recorded ? `${formatDuration(day.recorded)} logged` : "Empty"}</small>
          </label>
        ))}
      </div>
      {!editing && <div className="chip-actions">
        {weekdays.length > 1 && <button type="button" className="link-button" onClick={() => setSelected(weekdays)}>
          Select empty weekdays ({weekdays.length})</button>}
        {selected.length > 0 && <button type="button" className="link-button" onClick={() => setSelected([])}>Clear selection</button>}
      </div>}
    </fieldset>

    <fieldset className="time-step">
      <legend><span className="step-number">2</span> What were your hours?</legend>
      {mode === "times" ? <>
        <div className="preset-row" aria-label="Common working hours">
          {shiftPresets.map((preset) => (
            <button type="button" key={preset.label} aria-pressed={activePreset === preset}
              className={`preset-chip${activePreset === preset ? " is-selected" : ""}`}
              onClick={() => { setStart(preset.start); setEnd(preset.end); setBreakMinutes(preset.breakMinutes); }}>
              {preset.label}
            </button>
          ))}
        </div>
        <div className="time-grid">
          <label className="field">Started at
            <input type="time" name="startTime" value={start} step={300} required onChange={(event) => setStart(event.target.value)} />
          </label>
          <label className="field">Finished at
            <input type="time" name="endTime" value={end} step={300} required onChange={(event) => setEnd(event.target.value)} />
          </label>
          <label className="field">Unpaid break
            <select name="breakMinutes" value={breakMinutes} onChange={(event) => setBreakMinutes(Number(event.target.value))}>
              {breakChoices.map((choice) => <option key={choice.value} value={choice.value}>{choice.label}</option>)}
            </select>
          </label>
        </div>
        <p className={`time-summary${worked !== null && worked <= 0 ? " is-invalid" : ""}`} aria-live="polite">
          {worked === null ? "Enter a start and finish time." : worked <= 0 ? "The break is longer than the working time." : <>
            <strong>{formatDuration(worked)}</strong> per day
            <span> · {formatClock(start)} – {formatClock(end)}{overnight ? " (finishes next day)" : ""}{breakMinutes ? `, minus ${formatDuration(breakMinutes)} break` : ""}</span>
            {selected.length > 1 && <span> · <strong>{formatDuration(worked * selected.length)}</strong> for {selected.length} days</span>}
          </>}
        </p>
        <button type="button" className="link-button" onClick={() => setMode("hours")}>I only know the total hours</button>
      </> : <>
        <div className="time-grid">
          <label className="field">Hours
            <input name="hours" type="number" inputMode="numeric" min="0" max="24" step="1" placeholder="0" defaultValue={values.hours} />
          </label>
          <label className="field">Minutes
            <input name="remainingMinutes" type="number" inputMode="numeric" min="0" max="59" step="1" placeholder="0" defaultValue={values.remainingMinutes} />
          </label>
        </div>
        <button type="button" className="link-button" onClick={() => setMode("times")}>Enter start and finish times instead</button>
      </>}
    </fieldset>

    <fieldset className="time-step">
      <legend><span className="step-number">3</span> What did you work on? {mode === "times" && <small>(optional)</small>}</legend>
      <div className="form-grid">
        <label className="field">Project
          <select name="projectId" defaultValue={values.projectId}>
            <option value="">General work (no project)</option>
            {projects.map((project) => <option key={project.id} value={project.id}>{project.name}{project.active ? "" : " (archived)"}</option>)}
          </select>
        </label>
        <label className="field">Task or activity
          <input name="activity" maxLength={120} defaultValue={values.activity === "General work" ? "" : values.activity}
            placeholder="e.g. Client meeting, Development" required={mode === "hours"} />
        </label>
      </div>
      <details className="optional-details" open={Boolean(values.comment)}><summary>Add a note for your reviewer</summary>
        <label className="field"><span className="sr-only">Note</span><textarea name="comment" rows={2} maxLength={1000} defaultValue={values.comment} /></label>
      </details>
    </fieldset>

    <div className="form-actions">
      <button type="submit" className="button button-primary" disabled={pending || !selected.length || invalidTimes}>
        {pending ? "Saving…" : editing ? "Save changes" : selected.length > 1 ? `Save hours for ${selected.length} days` : "Save hours"}
      </button>
      {!selected.length && <span className="muted">Tick {editing ? "a day" : "at least one day"} above.</span>}
    </div>
  </>;
}
