"use client";

import { useActionState, useState } from "react";
import { breakChoices, formatClock, formatDuration, parseClock, shiftPresets, spanMinutes } from "./clock";
import type { FormResult } from "./common";

type Day = { value: string; weekday: string; date: string; future: boolean; recorded: number };

export function TimeEntryForm({ action, days, projects, initialDay }: {
  action: (previous: FormResult, form: FormData) => Promise<FormResult>;
  days: Day[];
  projects: { id: string; name: string }[];
  initialDay?: string;
}) {
  const [selected, setSelected] = useState<string[]>(initialDay ? [initialDay] : []);
  const [state, submit, pending] = useActionState(async (previous: FormResult, form: FormData) => {
    const result = await action(previous, form);
    if (!result.error) setSelected([]);
    return result;
  }, {});
  const [start, setStart] = useState("09:00");
  const [end, setEnd] = useState("18:00");
  const [breakMinutes, setBreakMinutes] = useState(60);

  const open = days.filter((day) => !day.future);
  const weekdays = open.slice(0, 5).filter((day) => !day.recorded).map((day) => day.value);
  const from = parseClock(start);
  const to = parseClock(end);
  const span = from !== null && to !== null && from !== to ? spanMinutes(from, to) : null;
  const worked = span === null ? null : span - breakMinutes;
  const overnight = from !== null && to !== null && to < from;
  const toggle = (value: string) => setSelected((current) =>
    current.includes(value) ? current.filter((item) => item !== value) : [...current, value]);
  const applyPreset = (preset: (typeof shiftPresets)[number]) => {
    setStart(preset.start);
    setEnd(preset.end);
    setBreakMinutes(preset.breakMinutes);
  };
  const activePreset = shiftPresets.find((preset) => preset.start === start && preset.end === end && preset.breakMinutes === breakMinutes);

  return (
    <form action={submit} className="time-entry-form">
      <fieldset className="time-step">
        <legend><span className="step-number">1</span> Which days did you work?</legend>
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
        <div className="chip-actions">
          {weekdays.length > 1 && <button type="button" className="link-button" onClick={() => setSelected(weekdays)}>
            Select empty weekdays ({weekdays.length})</button>}
          {selected.length > 0 && <button type="button" className="link-button" onClick={() => setSelected([])}>Clear selection</button>}
        </div>
      </fieldset>

      <fieldset className="time-step">
        <legend><span className="step-number">2</span> What were your hours?</legend>
        <div className="preset-row" aria-label="Common working hours">
          {shiftPresets.map((preset) => (
            <button type="button" key={preset.label} aria-pressed={activePreset === preset}
              className={`preset-chip${activePreset === preset ? " is-selected" : ""}`} onClick={() => applyPreset(preset)}>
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
      </fieldset>

      <fieldset className="time-step">
        <legend><span className="step-number">3</span> What did you work on? <small>(optional)</small></legend>
        <div className="form-grid">
          <label className="field">Project
            <select name="projectId" defaultValue="">
              <option value="">General work (no project)</option>
              {projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}
            </select>
          </label>
          <label className="field">Task or activity
            <input name="activity" maxLength={120} placeholder="e.g. Client meeting, Development" />
          </label>
        </div>
        <details className="optional-details"><summary>Add a note for your reviewer</summary>
          <label className="field"><span className="sr-only">Note</span><textarea name="comment" rows={2} maxLength={1000} /></label>
        </details>
      </fieldset>

      <div className="form-actions">
        <button type="submit" className="button button-primary" disabled={pending || !selected.length || worked === null || worked <= 0}>
          {pending ? "Saving…" : selected.length > 1 ? `Save hours for ${selected.length} days` : "Save hours"}
        </button>
        {!selected.length && <span className="muted">Tick at least one day above.</span>}
      </div>
      {state.error && <p className="form-error" role="alert">{state.error}</p>}
      {state.message && <p className="form-success" role="status">{state.message}</p>}
    </form>
  );
}
