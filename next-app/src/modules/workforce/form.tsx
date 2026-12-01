"use client";

import { useActionState } from "react";
import type { FormResult } from "./common";

export function WorkforceForm({ action, children, submit, compact = false }: {
  action: (previous: FormResult, form: FormData) => Promise<FormResult>;
  children?: React.ReactNode;
  submit: string;
  compact?: boolean;
}) {
  const [state, activate, pending] = useActionState(action, {});
  return (
    <form action={activate}>
      {children}
      <div className={compact ? undefined : "form-actions"}>
        <button type="submit" className={compact ? "button button-secondary" : "button button-primary"} disabled={pending}>{pending ? "Saving…" : submit}</button>
      </div>
      {state.error && <p className="form-error" role="alert">{state.error}</p>}
      {state.message && <p className="form-success" role="status">{state.message}</p>}
    </form>
  );
}
