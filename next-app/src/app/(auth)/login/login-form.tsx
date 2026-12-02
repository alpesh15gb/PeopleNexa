"use client";

import { useActionState, useState } from "react";

import { login, type LoginState } from "@/lib/auth-actions";

import styles from "./login.module.css";

const initialState: LoginState = {};

export function LoginForm({ next }: { next?: string }) {
  const [state, action, pending] = useActionState(login, initialState);
  const [showPassword, setShowPassword] = useState(false);

  return (
    <form action={action} className={styles.form}>
      {next && <input type="hidden" name="next" value={next} />}
      <div className={styles.field}>
        <label htmlFor="email">Work email</label>
        <input
          id="email"
          name="email"
          type="email"
          autoComplete="username"
          autoCapitalize="none"
          defaultValue={state.email}
          placeholder="you@company.com"
          required
          maxLength={254}
        />
      </div>
      <div className={styles.field}>
        <label htmlFor="password">Password</label>
        <div className={styles.passwordField}>
          <input
            id="password"
            name="password"
            type={showPassword ? "text" : "password"}
            autoComplete="current-password"
            required
            maxLength={256}
          />
          <button
            className={styles.reveal}
            type="button"
            aria-pressed={showPassword}
            aria-controls="password"
            onClick={() => setShowPassword((shown) => !shown)}
          >
            {showPassword ? "Hide" : "Show"}
            <span className={styles.srOnly}> password</span>
          </button>
        </div>
      </div>
      <label className={styles.remember}>
        <input type="checkbox" name="remember" />
        Keep me signed in
      </label>
      {state.error && <p className={styles.error} role="alert">{state.error}</p>}
      <button className={styles.submit} type="submit" disabled={pending}>
        {pending ? "Signing in…" : "Sign in"}
      </button>
    </form>
  );
}
