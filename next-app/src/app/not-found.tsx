import Link from "next/link";
import styles from "./(auth)/login/login.module.css";

export default function NotFound() {
  return (
    <main className={styles.screen}>
      <section className={styles.formContent} aria-labelledby="page-unavailable-title">
        <div className={styles.heading}>
          <h1 id="page-unavailable-title">Page unavailable</h1>
          <p className={styles.lead}>Return to People Nexa to find the pages available to you.</p>
        </div>
        <div className={styles.heading}><Link className="button button-primary" href="/workspaces">Go to my workspace</Link></div>
      </section>
    </main>
  );
}
