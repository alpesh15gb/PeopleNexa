import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ChevronRight } from "lucide-react";
import { getCurrentUser, getWorkspaceChoices } from "@/lib/auth";
import { logout } from "@/lib/auth-actions";
import { productLogo, productName } from "@/lib/brand";
import styles from "../login/login.module.css";

export const metadata: Metadata = { title: "Choose a workspace", robots: { index: false, follow: false } };

export default async function WorkspacesPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const choices = await getWorkspaceChoices(user.id);
  if (choices.length === 1) redirect(`/w/${encodeURIComponent(choices[0].slug)}/home`);

  return (
    <main className={styles.screen}>
      <section className={styles.formContent} aria-labelledby="workspace-choice-title">
        <div className={styles.brand}><Image src={productLogo} alt={productName} width={172} height={172} loading="eager" /></div>
        <div className={styles.heading}>
          <h1 id="workspace-choice-title">{choices.length ? "Choose a workspace" : "Workspace access unavailable"}</h1>
          <p className={styles.lead}>{choices.length ? "Select where you want to work." : "Ask your administrator to check your workspace access."}</p>
        </div>
        {choices.length > 0 && (
          <ul className={styles.workspaceChoices}>
            {choices.map(({ name, slug, role }) => (
              <li key={slug}>
                <Link className={styles.workspaceChoice} href={`/w/${encodeURIComponent(slug)}/home`}>
                  <span><strong>{name}</strong><small>{role}</small></span>
                  <ChevronRight size={17} aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        )}
        <form action={logout} className={styles.heading}>
          <button className="button button-secondary" type="submit">Sign out</button>
        </form>
      </section>
    </main>
  );
}
