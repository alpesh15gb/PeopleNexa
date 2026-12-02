import type { Metadata } from "next";
import Link from "next/link";
import { CalendarDays, Download, LockKeyhole, ReceiptIndianRupee } from "lucide-react";
import styles from "@/components/payroll.module.css";
import {
  addFormerPayrollEmployee, lockPayrollPeriod, refreshPayrollPeriod, reviewPayrollAttendance, runNativePayroll,
  savePayProfile, savePayrollAmounts, startPayrollPeriod,
} from "@/modules/payroll/actions";
import { decimalRupees } from "@/modules/payroll/calculation";
import { getPayrollPage } from "@/modules/payroll/view";
import { displayMinutes } from "@/modules/workforce/common";
import { WorkforceForm } from "@/modules/workforce/form";
import { Empty, Field, WorkforceHeader } from "@/modules/workforce/view";

export const metadata: Metadata = { title: "Payroll" };

type Query = Record<string, string | string[] | undefined>;
type Period = NonNullable<Awaited<ReturnType<typeof getPayrollPage>>["period"]>;
type Row = Period["rows"][number];

const monthFormatter = new Intl.DateTimeFormat("en-IN", { month: "long", year: "numeric", timeZone: "UTC" });
const moneyFormatter = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" });

function monthLabel(month: string) {
  return monthFormatter.format(new Date(`${month}-01T00:00:00Z`));
}

function money(paise: number | null) {
  return paise === null ? "–" : moneyFormatter.format(paise / 100);
}

function text(value: Query[string]) {
  return typeof value === "string" ? value : undefined;
}

function RupeeField({ label, name, value, required }: { label: string; name: string; value?: number; required?: boolean }) {
  return <Field label={label}>
    <input name={name} inputMode="decimal" pattern="[0-9]{1,8}([.][0-9]{1,2})?" maxLength={11}
      title="Enter rupees without commas, with up to two decimal places" required={required}
      defaultValue={value === undefined ? "" : decimalRupees(value)} />
  </Field>;
}

function formatWorked(minutes: number) {
  return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, "0")}m (${minutes} min)`;
}

function AttendanceEditor({ slug, month, version, row }: { slug: string; month: string; version: number; row: Row }) {
  return <details className={styles.editor}>
    <summary>{row.reviewNote ? "Edit attendance review" : "Review attendance"}</summary>
    <WorkforceForm action={reviewPayrollAttendance.bind(null, slug, month, row.id, version)} submit="Save attendance review" compact>
      <div className={styles.editorFields}>
        <label className={styles.check}><input type="checkbox" name="included" defaultChecked={row.included} /> Include in this payroll month</label>
        <Field label="Worked minutes (optional)">
          <input name="reviewedWorkedMinutes" type="number" min={0} step={1} placeholder={String(row.workedMinutes)}
            defaultValue={row.reviewedWorkedMinutes ?? undefined} />
          <small>Leave blank to use the recorded {formatWorked(row.workedMinutes)}{row.timesheetMinutes > 0 && row.timesheetMinutes === row.workedMinutes ? " from approved timesheets" : ""}.{row.timesheetMinutes > 0 && row.timesheetMinutes !== row.workedMinutes ? ` Approved timesheets show ${formatWorked(row.timesheetMinutes)}.` : ""} 60 minutes = 1 hour (8 h = 480).</small>
        </Field>
        <Field label="Overtime minutes">
          <input name="overtimeMinutes" type="number" min={0} step={1} defaultValue={row.overtimeMinutes} required />
          <small>Part of the worked time above, not extra. 60 minutes = 1 hour.</small>
        </Field>
        <Field label="Review reason"><textarea name="note" rows={2} maxLength={500} required defaultValue={row.reviewNote ?? ""} /></Field>
      </div>
    </WorkforceForm>
  </details>;
}

function PayEditor({ slug, month, version, row }: { slug: string; month: string; version: number; row: Row }) {
  return <div className={styles.editors}>
    <details className={styles.editor}>
      <summary>{row.profile ? "Edit recurring pay" : "Set up recurring pay"}</summary>
      <p className={styles.note}>Changes take effect in {monthLabel(month)} and carry forward until updated.</p>
      <WorkforceForm action={savePayProfile.bind(null, slug, month, row.id, version)} submit="Save recurring pay" compact>
        <div className={styles.editorFields}>
          <RupeeField label="Monthly base pay (₹)" name="base" value={row.profile?.basePaise} required />
          <RupeeField label="Recurring earnings (₹)" name="recurringEarnings" value={row.profile?.recurringEarningsPaise ?? 0} />
          <RupeeField label="Recurring deductions (₹)" name="recurringDeductions" value={row.profile?.recurringDeductionsPaise ?? 0} />
        </div>
      </WorkforceForm>
    </details>
    {row.profile && <details className={styles.editor}>
      <summary>Adjust pay for this month</summary>
      <WorkforceForm action={savePayrollAmounts.bind(null, slug, month, row.id, version)} submit="Save pay adjustment" compact>
        <div className={styles.editorFields}>
          <RupeeField label="Extra earnings (₹)" name="additionalEarnings" value={row.additionalEarningsPaise} />
          <RupeeField label="Extra deductions (₹)" name="additionalDeductions" value={row.additionalDeductionsPaise} />
          <Field label="Adjustment reason">
            <textarea name="note" rows={2} maxLength={500} defaultValue={row.payNote ?? ""} />
            <small>Required when an adjustment is entered.</small>
          </Field>
        </div>
      </WorkforceForm>
    </details>}
  </div>;
}

export default async function PayrollPage({ params, searchParams }: {
  params: Promise<{ workspaceSlug: string }>;
  searchParams: Promise<Query>;
}) {
  const { workspaceSlug: slug } = await params;
  const query = await searchParams;
  const attention = text(query.attention);
  const requestedNative = query.mode === "native";
  const {
    month, currentMonth, invalidMonth, monthClosed, archived, months, branches, departments, branch, department, page, pages, total,
    period, exceptions, missingProfiles, invalidAmounts, included, previewToken, totals, attention: focus,
  } = await getPayrollPage(slug, {
    month: text(query.month), branch: text(query.branch), department: text(query.department), page: text(query.page),
    attention: attention === "attendance" || (attention === "pay" && requestedNative) ? attention : undefined,
  });
  const path = `/w/${slug}/payroll`;
  const locked = Boolean(period?.lockedAt);
  const generated = Boolean(period?.nativeGeneratedAt);
  const native = locked && requestedNative;
  const href = ({ nextPage = page, nextMode = native, nextAttention = focus, nextBranch = branch, nextDepartment = department, nextMonth = month } = {}) => {
    const filters = new URLSearchParams({ month: nextMonth });
    if (nextBranch) filters.set("branch", nextBranch);
    if (nextDepartment) filters.set("department", nextDepartment);
    if (nextPage > 1) filters.set("page", String(nextPage));
    if (nextMode) filters.set("mode", "native");
    if (nextAttention) filters.set("attention", nextAttention);
    return `${path}?${filters}`;
  };

  return <div className="page-stack">
    <WorkforceHeader area="Finance" title="Payroll" description="Review one month of attendance, then generate an INR payroll register or export the approved inputs."
      links={[{ label: "Payroll history", href: `${path}/history` }]} />
    <section className={`card ${styles.monthBar}`} aria-labelledby="payroll-month-title">
      <div className={styles.monthHeading}>
        <span className={styles.monthIcon}><CalendarDays size={21} aria-hidden="true" /></span>
        <div>
          <h2 id="payroll-month-title">{monthLabel(month)}</h2>
          <p className="muted">India Standard Time</p>
        </div>
      </div>
      <form action={path} className={styles.monthFilter}>
        {native && <input type="hidden" name="mode" value="native" />}
        <Field label="Pay month"><input type="month" name="month" min="2000-01" max={currentMonth} defaultValue={month} required /></Field>
        <button className="button button-secondary">Open month</button>
      </form>
      {months.some((existing) => existing !== month) && <details className={styles.months}>
        <summary>Recent months</summary>
        <ul>{months.filter((existing) => existing !== month).slice(0, 6).map((existing) => <li key={existing}>
          <Link href={href({ nextMonth: existing, nextPage: 1, nextBranch: "", nextDepartment: "", nextAttention: "" })}>{monthLabel(existing)}</Link>
        </li>)}</ul>
      </details>}
      {invalidMonth && <p className={`form-error ${styles.monthError}`} role="alert">Choose a pay month through {monthLabel(currentMonth)}. Showing {monthLabel(month)}.</p>}
    </section>

    {archived && <section className={`card form-section ${styles.stage}`}>
      <h2>Imported payroll month</h2>
      <p>This month has a payroll run from the previous system. Its status and settlement are in Payroll history.</p>
      <Link className="button button-secondary" href={`${path}/history`}>Open payroll history</Link>
    </section>}

    {!period && !archived && <section className={`card form-section ${styles.stage}`}>
      <h2>Prepare attendance</h2>
      <p>Bring the month’s worked time and approved leave into one review. Worked time comes from Attendance clock-ins, or from approved timesheets for people who don’t clock in.</p>
      <WorkforceForm action={startPayrollPeriod.bind(null, slug, month)} submit="Start attendance review" />
    </section>}

    {period && !locked && <section className={`card form-section ${styles.stage}`}>
      <div className={styles.stageHeader}>
        <h2>Review attendance</h2>
        <span className="badge badge-on-leave">In review</span>
      </div>
      <p>Check worked time, approved leave, and overtime before locking the month.</p>
      <p className={styles.note}>{included} included · {exceptions} {exceptions === 1 ? "exception needs" : "exceptions need"} review</p>
      {exceptions > 0 ? focus !== "attendance" && <div className={styles.stageAction}>
        <Link className="button button-primary" href={`${href({ nextPage: 1, nextAttention: "attendance", nextBranch: "", nextDepartment: "" })}#payroll-employees`}>Review exceptions</Link>
      </div> : !monthClosed ? <p className={styles.note}>Lock attendance after this month ends in India.</p> : included === 0 ?
        <p className={styles.note}>Include at least one employee before locking.</p> :
        <WorkforceForm action={lockPayrollPeriod.bind(null, slug, month, period.version)} submit="Lock attendance" />}
    </section>}

    {period && locked && <section className={`card form-section ${styles.stage}`}>
      <div className={styles.stageHeader}>
        <h2>{generated ? "Payroll register ready" : "Choose how to process payroll"}</h2>
        <span className="badge badge-active"><LockKeyhole size={13} aria-hidden="true" /> Attendance locked</span>
      </div>
      <p>Both options use the same locked attendance for {included} {included === 1 ? "employee" : "employees"}.</p>
      <div className={styles.options}>
        <section className={styles.option}>
          <div className={styles.optionHeading}><ReceiptIndianRupee size={20} aria-hidden="true" /><h3>Run in People Nexa</h3></div>
          <p>{generated ? "Download the locked INR payroll register for all branches and departments." : "Set up recurring pay and one-time adjustments, then generate the monthly payroll register."}</p>
          {generated ? <a className="button button-primary" href={`${path}/${month}/register`}><Download size={16} aria-hidden="true" /> Download payroll register</a> :
            native ? <Link className="button button-secondary" href="#native-payroll">Continue payroll setup</Link> :
              <Link className="button button-primary" href={`${href({ nextPage: 1, nextMode: true, nextAttention: "" })}#native-payroll`}>Set up native payroll</Link>}
        </section>
        <section className={styles.option}>
          <div className={styles.optionHeading}><Download size={20} aria-hidden="true" /><h3>Send to another payroll system</h3></div>
          <p>The attendance CSV includes all included employees with branch and department. It contains attendance inputs for import or mapping.</p>
          <a className="button button-secondary" href={`${path}/${month}/export`}>Download attendance CSV</a>
        </section>
      </div>
    </section>}

    {period && (native || generated) && <section className={`card form-section ${styles.stage}`} id="native-payroll" aria-labelledby="native-payroll-title">
      <div className={styles.stageHeader}>
        <h2 id="native-payroll-title">{generated ? "Payroll totals" : "Set up and review pay"}</h2>
        {!generated && <Link href={href({ nextMode: false, nextAttention: "", nextPage: 1 })}>Back to attendance</Link>}
      </div>
      {!generated && <p>Monthly base and recurring amounts apply as entered. Finance enters any proration, overtime pay, leave deductions, and statutory amounts as adjustments. Finance handles statutory calculations and salary payments.</p>}
      {totals && <dl className={styles.totals}>
        <div><dt>Gross pay</dt><dd>{money(totals.grossPaise)}</dd></div>
        <div><dt>Deductions</dt><dd>{money(totals.deductionsPaise)}</dd></div>
        <div><dt>Net pay</dt><dd>{money(totals.netPaise)}</dd></div>
      </dl>}
      {!generated && (missingProfiles > 0 || invalidAmounts > 0) && <div className={styles.stageAction}>
        <p className="muted">{missingProfiles > 0 && `${missingProfiles} ${missingProfiles === 1 ? "employee needs" : "employees need"} pay setup. `}
          {invalidAmounts > 0 && `${invalidAmounts} ${invalidAmounts === 1 ? "employee has" : "employees have"} pay amounts that need correction.`}</p>
        {focus !== "pay" && <Link className="button button-primary" href={`${href({ nextPage: 1, nextAttention: "pay", nextBranch: "", nextDepartment: "" })}#payroll-employees`}>Review pay setup</Link>}
      </div>}
      {!generated && totals && <WorkforceForm action={runNativePayroll.bind(null, slug, month, period.version, previewToken)} submit="Generate payroll register">
        <label className={`${styles.check} ${styles.confirm}`}><input type="checkbox" name="confirmed" required /> Finance has reviewed all pay and deduction amounts for this month.</label>
      </WorkforceForm>}
    </section>}

    {period && <section className="card" id="payroll-employees" aria-labelledby="payroll-employees-title">
      <div className="section-heading">
        <div>
          <h2 id="payroll-employees-title">{native || generated ? "Employee pay" : "Employee attendance"}</h2>
          <p>{focus === "attendance" ? "Showing unresolved attendance exceptions." : focus === "pay" ? "Showing employees whose pay needs review." : "Filter the list by branch and department."}</p>
        </div>
        {!locked && <div className={styles.attendanceTools}>
          <WorkforceForm action={refreshPayrollPeriod.bind(null, slug, month, period.version)} submit="Refresh attendance" compact />
          <details className={styles.editor}>
            <summary>Add a former employee</summary>
            <p className={styles.note}>Use the employee number to include a former employee in this month for review.</p>
            <WorkforceForm action={addFormerPayrollEmployee.bind(null, slug, month, period.version)} submit="Add to review" compact>
              <div className={styles.editorFields}><Field label="Employee number"><input name="employeeNumber" maxLength={30} required /></Field></div>
            </WorkforceForm>
          </details>
        </div>}
      </div>
      <form action={path} className={`filter-bar ${styles.tableFilter}`}>
        <input type="hidden" name="month" value={month} />
        {native && <input type="hidden" name="mode" value="native" />}
        {focus && <input type="hidden" name="attention" value={focus} />}
        <Field label="Branch"><select name="branch" defaultValue={branch}>
          <option value="">All branches</option>{branches.map((item) => <option key={item} value={item}>{item}</option>)}
        </select></Field>
        <Field label="Department"><select name="department" defaultValue={department}>
          <option value="">All departments</option>{departments.map((item) => <option key={item} value={item}>{item}</option>)}
        </select></Field>
        <button className="button button-secondary">Apply filters</button>
        {(focus || branch || department) && <Link className="button button-secondary" href={href({ nextPage: 1, nextAttention: "", nextBranch: "", nextDepartment: "" })}>Clear filters</Link>}
      </form>
      {period.rows.length === 0 ? <Empty>{focus ? "There are no matching employees who need review." : "No employees match these filters."}</Empty> :
        <div className="table-wrap"><table role="table" className={`data-table ${styles.table}`}>
          <thead role="rowgroup"><tr role="row">
            <th scope="col">Employee</th><th scope="col">Branch / department</th>
            {native || generated ? <><th scope="col">Gross</th><th scope="col">Deductions</th><th scope="col">Net</th></> :
              <><th scope="col">Worked</th><th scope="col">Approved leave</th><th scope="col">Overtime</th></>}
            {!generated && <th scope="col">Review</th>}
          </tr></thead>
          <tbody role="rowgroup">{period.rows.map((row) => <tr key={row.id} role="row">
            <td role="cell" className={styles.rowTitle}><strong>{row.employeeName}</strong><small className="cell-meta">{row.employeeNumber}</small></td>
            <td role="cell" className={styles.rowScope}>{row.branch || "Unassigned"}<small className="cell-meta">{row.department || "Unassigned"}</small></td>
            {native || generated ? <>
              <td role="cell" className={styles.number} data-label="Gross">{money(row.grossPaise)}</td>
              <td role="cell" className={styles.number} data-label="Deductions">{money(row.deductionsPaise)}</td>
              <td role="cell" className={styles.number} data-label="Net"><strong>{money(row.netPaise)}</strong></td>
              {!generated && <td role="cell" className={styles.rowActions}>{row.included ? <>
                {!row.profile && <span className="badge badge-on-leave">Pay setup needed</span>}
                {row.profile && row.netPaise === null && <span className="badge badge-on-leave">Check pay amounts</span>}
                <PayEditor slug={slug} month={month} version={period.version} row={row} />
              </> : <span className="badge">Excluded</span>}</td>}
            </> : <>
              <td role="cell" className={styles.number} data-label="Worked">{displayMinutes(row.reviewedWorkedMinutes ?? row.workedMinutes)}
                {row.timesheetMinutes > 0 && (row.timesheetMinutes === row.workedMinutes
                  ? <small className="cell-meta">From timesheets</small>
                  : <small className="cell-meta">Timesheets: {displayMinutes(row.timesheetMinutes)}</small>)}</td>
              <td role="cell" className={styles.number} data-label="Approved leave">{displayMinutes(row.approvedLeaveMinutes)}</td>
              <td role="cell" className={styles.number} data-label="Overtime">{displayMinutes(row.overtimeMinutes)}</td>
              {!generated && <td role="cell" className={styles.rowActions}>
                {!row.included ? <span className="badge">Excluded</span> : row.reviewNote ? <span className="badge badge-active">Reviewed</span> :
                  row.issues.length > 0 && <span className="badge badge-on-leave">Needs review</span>}
                {row.issues.length > 0 && <ul className={styles.issues}>{row.issues.map((issue) => <li key={issue}>{issue}</li>)}</ul>}
                {row.reviewNote && <p className={styles.note}>{row.reviewNote}</p>}
                {!locked && <AttendanceEditor slug={slug} month={month} version={period.version} row={row} />}
              </td>}
            </>}
          </tr>)}</tbody>
        </table></div>}
      {total > 0 && <footer className="table-footer">
        <p>{total} {total === 1 ? "employee" : "employees"} · Page {page} of {pages}</p>
        {pages > 1 && <nav className="pagination" aria-label="Payroll employee pages">
          {page > 1 && <Link className="button button-secondary" href={href({ nextPage: page - 1 })}>Previous</Link>}
          {page < pages && <Link className="button button-secondary" href={href({ nextPage: page + 1 })}>Next</Link>}
        </nav>}
      </footer>}
    </section>}
  </div>;
}
