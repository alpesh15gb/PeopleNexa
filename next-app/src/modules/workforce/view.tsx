import Link from "next/link";
import { personName, type StaffMember } from "./common";

const statusLabels: Record<string, string> = {
  PENDING: "Pending",
  APPROVED: "Approved",
  REJECTED: "Rejected",
  CANCELLED: "Cancelled",
  COMPLETED: "Completed",
  WITHDRAWN: "Withdrawn",
  DRAFT: "Draft",
  SUBMITTED: "Submitted",
  RETURNED: "Returned",
  PUBLISHED: "Published",
  MIXED: "Mixed decision",
};

export function WorkforceHeader({ area, title, description, links }: {
  area: string;
  title: string;
  description: string;
  links?: { label: string; href: string }[];
}) {
  return (
    <header className="page-header">
      <div><p className="eyebrow">{area}</p><h1>{title}</h1><p>{description}</p></div>
      {links?.length ? <div className="header-actions">{links.map((link) => <Link className="button button-secondary" key={link.href} href={link.href}>{link.label}</Link>)}</div> : null}
    </header>
  );
}

export function Panel({ title, children }: { title: string; children: React.ReactNode }) {
  return <section className="card form-section"><h2>{title}</h2>{children}</section>;
}

export function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <label className="field">{label}{children}</label>;
}

export function StaffSelect({ staff, name = "employeeId", initial }: { staff: StaffMember[]; name?: string; initial?: string }) {
  return (
    <select name={name} required defaultValue={initial ?? ""}>
      <option value="" disabled>Choose an employee</option>
      {staff.filter((person) => person.status !== "INACTIVE").map((person) => <option key={person.id} value={person.id}>{personName(person)}</option>)}
    </select>
  );
}

export function WeekSelect({ choices, name = "weekStart", initial }: {
  choices: { value: string; label: string }[]; name?: string; initial?: string;
}) {
  return (
    <select name={name} required defaultValue={initial ?? choices[0]?.value}>
      {choices.map((choice) => <option key={choice.value} value={choice.value}>{choice.label}</option>)}
    </select>
  );
}

export function Status({ state }: { state: string }) {
  const tone = ["APPROVED", "PUBLISHED", "COMPLETED"].includes(state) ? " badge-active" :
    ["PENDING", "SUBMITTED", "RETURNED", "MIXED"].includes(state) ? " badge-on-leave" : "";
  return <span className={`badge${tone}`}>{statusLabels[state] ?? state}</span>;
}

export function Empty({ children }: { children: React.ReactNode }) {
  return <p className="panel-empty">{children}</p>;
}
