import type { ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";
import { productLogo, productName } from "@/lib/brand";
import styles from "@/app/(auth)/login/login.module.css";

export function IdentityCard({ title, description, children }: { title: string; description: string; children: ReactNode }) {
  return (
    <main className={styles.screen}>
      <section className={styles.formContent} aria-labelledby="identity-title">
        <div className={styles.brand}><Image src={productLogo} alt={`${productName} HRMS`} width={172} height={172} /></div>
        <div className={styles.heading}>
          <h1 id="identity-title">{title}</h1>
          <p className={styles.lead}>{description}</p>
        </div>
        <div className={styles.form}>{children}</div>
        <p className={styles.heading}><Link href="/login">Back to sign in</Link></p>
      </section>
    </main>
  );
}

export function NewPasswordFields() {
  return (
    <>
      <label className="field">
        <span>New password</span>
        <input name="password" type="password" autoComplete="new-password" minLength={12} maxLength={256} required />
        <small>Use at least 12 characters.</small>
      </label>
      <label className="field">
        <span>Confirm password</span>
        <input name="confirmation" type="password" autoComplete="new-password" minLength={12} maxLength={256} required />
      </label>
    </>
  );
}
