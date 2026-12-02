import Link from "next/link";
import type { ReactNode } from "react";
import type { TalentPerson } from "./server";

export type TalentSearch = Promise<{ error?: string | string[]; notice?: string | string[] }>;

export function TalentPage({ title, description, children, links }: { title: string; description: string; children: ReactNode; links?: { href: string; label: string }[] }) {
  return (
    <div className="page-stack">
      <header className="page-header">
        <div><h1>{title}</h1><p>{description}</p></div>
        {links?.length ? <div className="header-actions">{links.map(({ href, label }) => <Link key={href} className="button button-secondary" href={href}>{label}</Link>)}</div> : null}
      </header>
      {children}
    </div>
  );
}

export async function TalentNotice({ search }: { search: TalentSearch }) {
  const { error, notice } = await search;
  const message = typeof error === "string" ? error : typeof notice === "string" ? notice : null;
  return message ? <p className={error ? "form-error" : "form-success"} role={error ? "alert" : "status"}>{message.slice(0, 300)}</p> : null;
}

export function Panel({ title, children }: { title: string; children: ReactNode }) {
  return <section className="card form-section"><h2>{title}</h2>{children}</section>;
}

export function TalentStatus({ value }: { value: string }) {
  const label = value.toLowerCase().replaceAll("_", " ");
  return <span className={`badge ${["COMPLETE", "APPROVED", "PUBLISHED", "HIRED", "ACTIVE", "OPEN"].includes(value) ? "badge-active" : ""}`}>{label[0].toUpperCase()}{label.slice(1)}</span>;
}

export function Input({ name, label, type, maxLength = 120, required = true, min, max, value }: {
  name: string; label: string; type?: string; maxLength?: number; required?: boolean; min?: number; max?: number; value?: string | number;
}) {
  return <label className="field">{label}<input name={name} type={type ?? "text"} maxLength={maxLength} required={required} min={min} max={max} defaultValue={value} /></label>;
}

export function Textbox({ name, label, required = true, maxLength = 3500, value }: { name: string; label: string; required?: boolean; maxLength?: number; value?: string }) {
  return <label className="field">{label}<textarea rows={3} name={name} maxLength={maxLength} required={required} defaultValue={value} /></label>;
}

export function Select({ name, label, values, required = true, placeholder = "Select…", value = "" }: {
  name: string; label: string; values: { value: string; label: string }[]; required?: boolean; placeholder?: string; value?: string;
}) {
  return (
    <label className="field">{label}
      <select name={name} required={required} defaultValue={value}>
        <option value="">{placeholder}</option>
        {values.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
      </select>
    </label>
  );
}

export function staffName(person: Pick<TalentPerson, "firstName" | "lastName">) {
  return `${person.firstName} ${person.lastName}`;
}

export function Staff({ name = "employee", label = "Employee", staff, required = true, placeholder, value }: {
  name?: string; label?: string; staff: TalentPerson[]; required?: boolean; placeholder?: string; value?: string;
}) {
  // Inactive people can't be assigned new work, so they are left out (unless already selected).
  const choices = staff.filter((person) => person.status !== "INACTIVE" || person.id === value);
  return <Select name={name} label={label} values={choices.map((person) => ({ value: person.id, label: staffName(person) }))} required={required} placeholder={placeholder} value={value} />;
}

export function Button({ children, secondary = false }: { children: ReactNode; secondary?: boolean }) {
  return <button type="submit" className={`button ${secondary ? "button-secondary" : "button-primary"}`}>{children}</button>;
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="panel-empty">{children}</p>;
}

export const utcTime = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" });
