"use client";

import type { ReactNode } from "react";
import { useActionState } from "react";
import type { IdentityFormState } from "./validation";

type Props = {
  action: (state: IdentityFormState, data: FormData) => Promise<IdentityFormState>;
  children: ReactNode;
  submitLabel: string;
  compact?: boolean;
  hideFormOnSuccess?: boolean;
};

export function IdentityForm({ action, children, submitLabel, compact, hideFormOnSuccess }: Props) {
  const [state, submit, pending] = useActionState(action, {});
  if (state.message && hideFormOnSuccess) return <p role="status">{state.message}</p>;
  return (
    <form action={submit} className={compact ? "role-assignment" : "page-stack"}>
      {children}
      <div><button type="submit" className={compact ? "button button-secondary" : "button button-primary"} disabled={pending}>
        {pending ? "Working…" : submitLabel}
      </button></div>
      {!pending && state.error && <p className="form-error" role="alert">{state.error}</p>}
      {!pending && state.message && <p className="form-success" role="status">{state.message}</p>}
    </form>
  );
}
