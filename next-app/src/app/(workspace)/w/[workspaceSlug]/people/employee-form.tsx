"use client";

import Link from "next/link";
import { useActionState, useEffect, useId, useRef, useState } from "react";
import {
  employeeStatuses,
  employmentTypeNames,
  employmentTypes,
  statusNames,
  type EmployeeFormState,
  type EmployeeFormValues,
} from "@/modules/people/employee";
import type { EmployeeReferenceChoices } from "@/modules/people/queries";

type Props = {
  action: (previous: EmployeeFormState, data: FormData) => Promise<EmployeeFormState>;
  initialValues: EmployeeFormValues;
  managerOptions?: { id: string; name: string }[];
  referenceOptions: EmployeeReferenceChoices;
  showPrivate: boolean;
  statusHint?: string;
  cancelHref: string;
  submitLabel: string;
};

export function EmployeeForm({ action, initialValues, managerOptions, referenceOptions, showPrivate, statusHint, cancelHref, submitLabel }: Props) {
  const [state, submit, pending] = useActionState(action, {});
  const [values, setValues] = useState(initialValues);
  const form = useRef<HTMLFormElement>(null);
  const listGroup = useId();
  const allowsUnrecorded = (key: "workEmail" | "employmentType" | "startDate") =>
    initialValues.version !== "" && initialValues[key] === "";

  useEffect(() => {
    if (state.error) {
      const invalidField = form.current?.querySelector<HTMLElement>('[aria-invalid="true"]');
      const message = form.current?.querySelector<HTMLElement>('[role="alert"]');
      (invalidField ?? message)?.focus();
    }
  }, [state]);

  function change(key: keyof EmployeeFormValues, value: string) {
    setValues((current) => ({ ...current, [key]: value }));
  }

  function fieldMessage(key: keyof EmployeeFormValues) {
    const message = state.fieldErrors?.[key];
    if (message) return <span className="field-error" id={`employee-${key}-error`}>{message}</span>;
  }

  function textInput(
    key: keyof EmployeeFormValues,
    label: string,
    options: { type?: string; optional?: boolean; max?: number; suggestions?: string[] } = {},
  ) {
    const invalid = Boolean(state.fieldErrors?.[key]);
    const listId = options.suggestions?.length ? `${listGroup}-${key}` : undefined;
    return (
      <label className="field">
        <span>{label}</span>
        <input
          name={key}
          type={options.type ?? "text"}
          value={values[key]}
          required={!options.optional}
          maxLength={options.max}
          list={listId}
          aria-invalid={invalid || undefined}
          aria-describedby={invalid ? `employee-${key}-error` : undefined}
          onChange={(event) => change(key, event.currentTarget.value)}
        />
        {listId && (
          <datalist id={listId}>
            {options.suggestions?.map((name) => <option key={name} value={name} />)}
          </datalist>
        )}
        {fieldMessage(key)}
      </label>
    );
  }

  function filterField(
    key: "managerId" | "status" | "employmentType",
    label: string,
    items: { id: string; name: string }[],
    hint?: string,
  ) {
    const invalid = Boolean(state.fieldErrors?.[key]);
    const describedBy = [hint && `employee-${key}-hint`, invalid && `employee-${key}-error`].filter(Boolean).join(" ");
    return (
      <div className="field">
        <label htmlFor={`employee-${key}`}>{label}</label>
        <select
          id={`employee-${key}`}
          name={key}
          value={values[key]}
          aria-invalid={invalid || undefined}
          aria-describedby={describedBy || undefined}
          onChange={(event) => change(key, event.currentTarget.value)}
        >
          {items.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
        {hint && <small className="muted" id={`employee-${key}-hint`}>{hint}</small>}
        {fieldMessage(key)}
      </div>
    );
  }

  return (
    <form ref={form} action={submit} className="page-stack">
      <input name="version" value={values.version} type="hidden" />
      {state.error && <p className="form-error" role="alert" tabIndex={-1}>{state.error}</p>}

      <section className="card form-section" aria-labelledby="basic-information">
        <h2 id="basic-information">Basic information</h2>
        <div className="form-grid">
          {textInput("firstName", "First name", { max: 80 })}
          {textInput("lastName", "Last name", { max: 80 })}
          {textInput("employeeNumber", "Employee ID", { max: 30 })}
          {textInput("workEmail", "Work email", { type: "email", max: 254, optional: allowsUnrecorded("workEmail") })}
        </div>
      </section>

      <section className="card form-section" aria-labelledby="employment-information">
        <h2 id="employment-information">Employment</h2>
        <div className="form-grid">
          {textInput("jobTitle", "Job title", { max: 100, suggestions: referenceOptions.jobTitle })}
          {textInput("department", "Department", { max: 100, suggestions: referenceOptions.department })}
          {textInput("location", "Location", { max: 100, suggestions: referenceOptions.location })}
          {managerOptions && filterField("managerId", "Manager", [{ id: "", name: "No manager assigned" }, ...managerOptions])}
          {filterField("employmentType", "Employment type", [
            ...(allowsUnrecorded("employmentType") ? [{ id: "", name: "Not recorded" }] : []),
            ...employmentTypes.map((id) => ({ id, name: employmentTypeNames[id] })),
          ])}
          {filterField("status", "Status", employeeStatuses.map((id) => ({ id, name: statusNames[id] })), statusHint)}
          {textInput("startDate", "Start date", { type: "date", optional: allowsUnrecorded("startDate") })}
        </div>
      </section>

      {showPrivate && (
        <section className="card form-section" aria-labelledby="private-contact">
          <h2 id="private-contact">Private contact information</h2>
          <div className="form-grid">
            {textInput("personalEmail", "Personal email (optional)", { type: "email", max: 254, optional: true })}
            {textInput("phone", "Phone (optional)", { type: "tel", max: 40, optional: true })}
          </div>
        </section>
      )}

      <div className="form-actions">
        <Link href={cancelHref} className="button button-secondary">Cancel</Link>
        <button type="submit" className="button button-primary" disabled={pending}>
          {pending ? "Saving…" : submitLabel}
        </button>
      </div>
    </form>
  );
}
