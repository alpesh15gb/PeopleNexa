"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Boxes, BriefcaseBusiness, Building2, CalendarDays, CalendarRange, ChartColumn, ClipboardList, Clock3, GraduationCap, Inbox, LayoutDashboard, ListChecks, MailPlus, Menu, MessageSquareText, Plug, ShieldCheck, Target, UsersRound, Wallet, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { productLogo, productName } from "@/lib/brand";
import type { WorkspaceDestination, WorkspaceIcon, WorkspaceSubpage } from "@/lib/workspace-navigation";

const icons: Record<WorkspaceIcon, typeof LayoutDashboard> = {
  dashboard: LayoutDashboard,
  inbox: Inbox,
  people: UsersRound,
  roles: ShieldCheck,
  audit: ClipboardList,
  leave: CalendarDays,
  time: Clock3,
  timesheet: ClipboardList,
  roster: CalendarRange,
  request: ListChecks,
  recruiting: BriefcaseBusiness,
  onboarding: ListChecks,
  learning: GraduationCap,
  goal: Target,
  chart: ChartColumn,
  voice: MessageSquareText,
  survey: ClipboardList,
  integration: Plug,
  apps: Boxes,
  organization: Building2,
  invite: MailPlus,
  payroll: Wallet,
};

type WorkspaceNavProps = {
  workspace: string;
  home: string;
  user: string;
  initials: string;
  role: string;
  destinations: WorkspaceDestination[];
};

function NavigationPanel({
  workspace, home, user, initials, role, destinations, close,
}: WorkspaceNavProps & { close?: () => void }) {
  const path = usePathname();
  const sections = [...new Set(destinations.map(({ section }) => section))];

  return (
    <>
      <div className="workspace-brand-row">
        <Link href={home} className="workspace-brand" aria-label={`${productName} home`} title={productName} onClick={close}>
          <span className="workspace-mark" aria-hidden="true">
            <Image src={productLogo} alt="" width={76} height={76} />
          </span>
          <span><strong>{productName}</strong><small>HR Workspace</small></span>
        </Link>
        {close && <button type="button" className="icon-button" aria-label="Close workspace menu" onClick={close}><X size={18} aria-hidden /></button>}
      </div>
        <div className="workspace-identity">
          <span className="sidebar-avatar" aria-hidden>{initials}</span>
          <span><strong>{user}</strong><small>{role}</small></span>
        </div>
        <nav className="workspace-links" aria-label="Workspace">
          {sections.map((section) => <div key={section} className="workspace-nav-group">
            <div className="workspace-nav-caption">{section}</div>
          {destinations.filter((item) => item.section === section).map(({ label, href, icon }) => {
            const Icon = icons[icon];
            const active = path === href || path.startsWith(`${href}/`);
            return (
              <Link
                key={href}
                href={href}
                aria-current={active ? "page" : undefined}
                aria-label={label}
                title={label}
                className={active ? "workspace-link workspace-link-active" : "workspace-link"}
                onClick={close}
              >
                <Icon size={19} strokeWidth={1.85} aria-hidden />
                <span>{label}</span>
              </Link>
            );
          })}
          </div>)}
        </nav>
        <div className="workspace-tenant" title={workspace}>{workspace}</div>
    </>
  );
}

export function WorkspaceNav(props: WorkspaceNavProps) {
  const drawer = useRef<HTMLDialogElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const [menuReady, setMenuReady] = useState(false);

  useEffect(() => {
    setMenuReady(true);
    const mode = window.matchMedia("(max-width: 790px)");
    const closeDesktop = (event: MediaQueryListEvent) => {
      if (!event.matches) drawer.current?.close();
    };
    mode.addEventListener("change", closeDesktop);
    return () => mode.removeEventListener("change", closeDesktop);
  }, []);

  return <>
    <button ref={toggle} id="workspace-menu-toggle" type="button" className="workspace-menu-toggle icon-button"
      aria-haspopup="dialog" aria-controls="workspace-mobile-menu" aria-label="Open workspace menu"
      disabled={!menuReady}
      onClick={() => drawer.current?.showModal()}>
      <Menu size={21} aria-hidden />
    </button>
    <aside id="workspace-sidebar" className="workspace-sidebar"><NavigationPanel {...props} /></aside>
    <dialog ref={drawer} id="workspace-mobile-menu" className="workspace-mobile-drawer" aria-label="Workspace menu"
      onClose={() => toggle.current?.focus()}>
      <div className="workspace-sidebar"><NavigationPanel {...props} close={() => drawer.current?.close()} /></div>
    </dialog>
  </>;
}

export function WorkspaceSection({
  base, ownEmployeeId, showDirectory, destinations, subpages,
}: {
  base: string;
  ownEmployeeId: string | null;
  showDirectory: boolean;
  destinations: WorkspaceDestination[];
  subpages: WorkspaceSubpage[];
}) {
  const path = usePathname();
  const people = path.startsWith(`${base}/people`);
  const hierarchy = path === `${base}/people/hierarchy`;
  const active = destinations.find(({ href }) => path === href || path.startsWith(`${href}/`));
  const isOwnProfile = Boolean(ownEmployeeId && (path === `${base}/people/${ownEmployeeId}` || path === `${base}/me`));
  const homeLabel = destinations.find((destination) => destination.icon === "dashboard")?.label ?? "Dashboard";
  const links = active && active.section !== "Workspace"
    ? [
        { label: homeLabel, href: `${base}/home`, active: false },
        { label: active.label, href: active.href, active: !subpages.some((item) => item.href === path) },
        ...subpages.filter((item) => item.parent === active.href).map((item) => ({ label: item.label, href: item.href, active: path === item.href })),
      ]
    : [
        { label: homeLabel === "Dashboard" ? "Overview" : homeLabel, href: `${base}/home`, active: path === `${base}/home` },
        { label: "Inbox", href: `${base}/inbox`, active: path.endsWith("/inbox") },
        ...(showDirectory ? [{ label: "Employee directory", href: `${base}/people`, active: people && !isOwnProfile && !hierarchy }] : []),
        ...(showDirectory ? [{ label: "Company hierarchy", href: `${base}/people/hierarchy`, active: hierarchy }] : []),
        ...(ownEmployeeId ? [{ label: "My profile", href: `${base}/me`, active: isOwnProfile }] : []),
      ];

  return (
    <nav className="workspace-section-links" aria-label="Workspace pages">
      {links.map(({ label, href, active }) => (
        <Link key={href} href={href} aria-current={active ? "page" : undefined}>{label}</Link>
      ))}
    </nav>
  );
}

export function WorkspaceSectionTitle({ destinations }: { destinations: WorkspaceDestination[] }) {
  const path = usePathname();
  const active = destinations.find(({ href }) => path === href || path.startsWith(`${href}/`));
  const title = active?.label === "My profile" ? "My profile" : active?.icon === "people" && active.label === "People"
    ? path === `${active.href}/hierarchy` ? "Company hierarchy" : "Employee Management"
    : active?.label ?? "Workspace";
  return (
    <span className="workspace-section-title">
      <span className="workspace-compact-brand">{productName}</span>
      <span>{title}</span>
    </span>
  );
}
