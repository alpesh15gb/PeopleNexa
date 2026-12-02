"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

export function ReportRunRefresh({ active }: { active: boolean }) {
  const router = useRouter();
  useEffect(() => {
    if (!active) return;
    const refresh = window.setInterval(() => {
      if (document.visibilityState === "visible") router.refresh();
    }, 4_000);
    const stop = window.setTimeout(() => window.clearInterval(refresh), 30_000);
    return () => {
      window.clearInterval(refresh);
      window.clearTimeout(stop);
    };
  }, [active, router]);

  return active && <button className="button button-secondary" type="button" onClick={() => router.refresh()}>Refresh status</button>;
}
