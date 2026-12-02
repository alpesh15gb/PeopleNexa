import type { Prisma } from "@prisma/client";

import { formatInstant } from "@/lib/time-zone";
import { checkInKeyResult, removeKeyResult, saveKeyResult } from "./okr-actions";
import { Button, Input, utcTime } from "./ui";
import styles from "./okr-view.module.css";

type KeyResult = {
  id: string;
  title: string;
  unit: string;
  baseline: Prisma.Decimal;
  target: Prisma.Decimal;
  current: Prisma.Decimal;
  weight: number;
  version: number;
  checkIns: {
    id: string;
    createdAt: Date;
    previousValue: Prisma.Decimal;
    currentValue: Prisma.Decimal;
    note: string;
  }[];
};

export function GoalFilterFields({ employee, kind }: { employee?: string; kind?: string }) {
  return <>
    {employee && <input type="hidden" name="employee filter" value={employee} />}
    {kind && <input type="hidden" name="goal filter" value={kind} />}
  </>;
}

export function GoalProgress({ label, value }: { label: string; value: number }) {
  return <div className={styles.progress}>
    <div className={styles.progressLabel}><span>{label}</span><strong>{value}%</strong></div>
    <progress aria-label={label} max={100} value={value} />
  </div>;
}

function valuesProgress(result: KeyResult) {
  const range = result.target.minus(result.baseline);
  if (range.isZero()) return 0;
  return Math.max(0, Math.min(100, result.current.minus(result.baseline).div(range).times(100).floor().toNumber()));
}

function NumericResult({ name, label, value }: { name: string; label: string; value?: string }) {
  return <label className="field">
    {label}
    <input name={name} type="number" step="0.0001" defaultValue={value} required />
  </label>;
}

function KeyResultFields({ result }: { result?: KeyResult }) {
  return <div className="form-grid">
    <Input name="title" label="Key result" value={result?.title} />
    <Input name="unit" label="Unit (such as %, hours, or customers)" value={result?.unit} maxLength={40} />
    <NumericResult name="baseline" label="Starting value" value={result?.baseline.toString() ?? "0"} />
    <NumericResult name="target" label="Target value" value={result?.target.toString()} />
    <Input name="weight" label="Relative weight" type="number" min={1} max={100} value={result?.weight ?? 1} />
  </div>;
}

export function KeyResults({ slug, goalId, results, editable, checkIn, employee, kind, timeZone = "UTC" }: {
  timeZone?: string;
  slug: string;
  goalId: string;
  results: KeyResult[];
  editable: boolean;
  checkIn: boolean;
  employee?: string;
  kind?: string;
}) {
  const save = saveKeyResult.bind(null, slug, goalId);
  const remove = removeKeyResult.bind(null, slug, goalId);
  const record = checkInKeyResult.bind(null, slug, goalId);
  const headingId = `key-results-${goalId}`;
  return <section className={styles.keyResults} aria-labelledby={headingId}>
    <h4 id={headingId}>Key results</h4>
    {!results.length && <p className="muted">{editable ? "Add a measurable result before submitting this objective." : "No key results have been added."}</p>}
    {results.map((result) => <article key={result.id} className={styles.result}>
      <h5>{result.title}</h5>
      <dl className={styles.resultValues}>
        <div><dt>Starting value</dt><dd>{result.baseline.toString()} {result.unit}</dd></div>
        <div><dt>Current</dt><dd>{result.current.toString()} {result.unit}</dd></div>
        <div><dt>Target</dt><dd>{result.target.toString()} {result.unit}</dd></div>
        <div><dt>Weight</dt><dd>{result.weight}</dd></div>
      </dl>
      <GoalProgress label={`Progress for ${result.title}`} value={valuesProgress(result)} />
      {editable && <details className={styles.disclosure}>
        <summary>Edit key result</summary>
        <form action={save} className={styles.action}>
          <GoalFilterFields employee={employee} kind={kind} />
          <input type="hidden" name="id" value={result.id} />
          <input type="hidden" name="version" value={result.version} />
          <KeyResultFields result={result} />
          <div className="form-actions"><Button secondary>Save changes</Button></div>
        </form>
        <form action={remove} className="form-actions">
          <GoalFilterFields employee={employee} kind={kind} />
          <input type="hidden" name="id" value={result.id} />
          <input type="hidden" name="version" value={result.version} />
          <Button secondary>Remove key result</Button>
        </form>
      </details>}
      {checkIn && <details className={styles.disclosure}>
        <summary>Record a check-in</summary>
        <form action={record} className={styles.action}>
          <GoalFilterFields employee={employee} kind={kind} />
          <input type="hidden" name="id" value={result.id} />
          <input type="hidden" name="version" value={result.version} />
          <div className="form-grid">
            <NumericResult name="current" label={`Current value (${result.unit})`} value={result.current.toString()} />
            <Input name="note" label="Check-in note" maxLength={1000} required={false} />
          </div>
          <div className="form-actions"><Button secondary>Save check-in</Button></div>
        </form>
      </details>}
      {result.checkIns.length > 0 && <details className={styles.disclosure}>
        <summary>Check-in history</summary>
        <ul className="activity-list">{result.checkIns.map((entry) => <li key={entry.id}>
          <span>{entry.previousValue.toString()} to {entry.currentValue.toString()} {result.unit}{entry.note && ` · ${entry.note}`}</span>
          <small>{formatInstant(entry.createdAt, timeZone)}</small>
        </li>)}</ul>
      </details>}
    </article>)}
    {editable && <details className={styles.disclosure}>
      <summary>Add key result</summary>
      <form action={save} className={styles.action}>
        <GoalFilterFields employee={employee} kind={kind} />
        <KeyResultFields />
        <div className="form-actions"><Button secondary>Add key result</Button></div>
      </form>
    </details>}
  </section>;
}
