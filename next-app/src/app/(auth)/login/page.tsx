import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { redirect } from "next/navigation";

import { getCurrentUser, getDefaultWorkspaceSlug } from "@/lib/auth";
import { productLogo, productName } from "@/lib/brand";

import styles from "./login.module.css";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Sign in" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ passwordChanged?: string | string[] }> }) {
  const user = await getCurrentUser();
  if (user) {
    const slug = await getDefaultWorkspaceSlug(user.id);
    if (slug) redirect(`/w/${encodeURIComponent(slug)}/home`);
  }
  const { passwordChanged } = await searchParams;

  return (
    <main className={styles.screen}>
      <section className={styles.formContent} aria-labelledby="sign-in-title">
        <div className={styles.brand}>
          <Image src={productLogo} alt={`${productName} HRMS`} width={172} height={172} />
        </div>
        <div className={styles.heading}>
          <h1 id="sign-in-title">Sign in</h1>
          <p className={styles.lead}>Use your work email to access your workspace.</p>
        </div>
        {passwordChanged === "1" && <p className="form-success" role="status">Your password was updated. Sign in with your new password.</p>}
        <LoginForm />
        <p className={styles.heading}><Link href="/forgot-password">Forgot password?</Link></p>
        {process.env.SHOW_DEMO_LOGIN === "1" && (
          <aside className={styles.demo} aria-label="Demo sign-in">
            <p className={styles.demoHeading}>Demo administrator</p>
            <p><code>admin@northstar.test</code></p>
            <p><code>{process.env.SEED_DEMO_PASSWORD || "NorthstarDemo!42"}</code></p>
          </aside>
        )}
      </section>
    </main>
  );
}
