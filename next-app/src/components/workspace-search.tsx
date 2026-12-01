"use client";

import { Search, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { WorkspaceDestination } from "@/lib/workspace-navigation";

export function WorkspaceSearch({ pages }: { pages: WorkspaceDestination[] }) {
  const [query, setQuery] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const matches = useRef<HTMLUListElement>(null);
  const router = useRouter();
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const results = pages.filter((page) => {
    const text = `${page.label} ${page.section} ${page.href.split("/").slice(3).join(" ")}`.toLowerCase();
    return terms.every((term) => text.includes(term));
  });

  function open() {
    if (!dialog.current || dialog.current.open) return;
    setQuery("");
    dialog.current.showModal();
    input.current?.focus();
  }

  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k" && !document.querySelector("dialog[open]")) {
        event.preventDefault();
        open();
      }
    }
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, []);

  return <>
    <button type="button" ref={trigger} className="topbar-sign-out workspace-search-trigger" aria-haspopup="dialog"
      aria-label="Find a page" aria-keyshortcuts="Control+K Meta+K" onClick={open}>
      <Search size={17} aria-hidden /> <span>Find a page</span>
    </button>
    <dialog ref={dialog} className="workspace-search-dialog" aria-labelledby="workspace-search-title" onClose={() => trigger.current?.focus()}>
      <div className="workspace-search-heading">
        <h2 id="workspace-search-title">Find a page</h2>
        <button type="button" className="icon-button" aria-label="Close page search" onClick={() => dialog.current?.close()}><X size={18} aria-hidden /></button>
      </div>
      <label className="field"><span className="sr-only">Search workspace pages</span>
        <input ref={input} type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search modules and tools"
          onKeyDown={(event) => {
            if (event.key === "ArrowDown") {
              event.preventDefault();
              matches.current?.querySelector("a")?.focus();
            } else if (event.key === "Enter" && terms.length && results[0]) {
              event.preventDefault();
              dialog.current?.close();
              router.push(results[0].href);
            }
          }} />
      </label>
      <p className="sr-only" role="status">{results.length} matching {results.length === 1 ? "page" : "pages"}</p>
      <ul ref={matches} className="workspace-search-results">
        {results.map((page) => <li key={page.href}>
          <Link href={page.href} onClick={() => dialog.current?.close()}><strong>{page.label}</strong><small>{page.section}</small></Link>
        </li>)}
      </ul>
      {!results.length && <p className="muted">No pages match this search.</p>}
    </dialog>
  </>;
}
