import { can, hasTenantGrant, type WorkspaceContext } from "./access";

export type WorkspaceIcon = "dashboard" | "inbox" | "people" | "roles" | "audit" | "leave" | "time" | "roster" | "request" | "recruiting" | "onboarding" | "learning" | "goal" | "chart" | "voice" | "survey" | "integration" | "apps" | "organization" | "invite" | "payroll";
export type WorkspaceDestination = {
  label: string;
  href: string;
  icon: WorkspaceIcon;
  section: string;
};

export type WorkspaceSubpage = WorkspaceDestination & { parent: string };

type Module = [label: string, path: string, icon: WorkspaceIcon, resource: string];
const groups: [section: string, items: Module[]][] = [
  ["Workforce", [
    ["Leave", "leave", "leave", "leave"], ["Request Desk", "requests", "request", "requests"],
    ["Time Tracking", "time", "time", "time"], ["Attendance", "attendance", "time", "attendance"], ["Roster", "roster", "roster", "roster"],
  ]],
  ["Talent", [
    ["Recruitment", "recruiting", "recruiting", "recruiting"], ["Onboarding", "onboarding", "onboarding", "onboarding"],
    ["Training", "learning", "learning", "training"], ["Goals & OKRs", "goals", "goal", "goals"],
    ["Performance", "performance", "chart", "performance"], ["Performance Pulse", "pulse", "voice", "pulse"],
    ["Career Development", "career", "goal", "career"],
  ]],
  ["Employee services", [
    ["Reports and Analytics", "reports", "chart", "reports"], ["Surveys", "surveys", "survey", "surveys"],
    ["Employee Voice", "voice", "voice", "voice"], ["Discipline", "discipline", "audit", "discipline"],
    ["App Builder", "apps", "apps", "apps"],
  ]],
  ["Finance", [["Payroll", "payroll", "payroll", "payroll"]]],
  ["Administration", [
    ["Employee invitations", "admin/invitations", "invite", "invitations"],
    ["Organization settings", "admin/organization", "organization", "organization"],
    ["Roles & access", "admin/roles", "roles", "role"], ["Audit log", "admin/audit", "audit", "audit"],
    ["Integrations", "integrations", "integration", "integrations"],
  ]],
];

export function workspaceDestinations(workspace: WorkspaceContext): WorkspaceDestination[] {
  const base = `/w/${workspace.tenant.slug}`;
  const entries: WorkspaceDestination[] = [
    { label: "Dashboard", href: `${base}/home`, icon: "dashboard", section: "Workspace" },
    { label: "Inbox", href: `${base}/inbox`, icon: "inbox", section: "Workspace" },
  ];
  if (can(workspace, "employee", "read")) entries.push({ label: "People", href: `${base}/people`, icon: "people", section: "Workspace" });
  for (const [section, items] of groups) {
    for (const [label, path, icon, resource] of items) {
      const allowed = section === "Administration" || section === "Finance"
        ? hasTenantGrant(workspace, resource, resource === "audit" ? "read" : "manage")
        : can(workspace, resource, "read");
      if (allowed) entries.push({ label, href: `${base}/${path}`, icon, section });
    }
  }
  return entries;
}

const subpages: [label: string, parent: string, segment: string, resource: string, action: "read" | "manage"][] = [
  ["Company hierarchy", "people", "hierarchy", "employee", "read"],
  ["Leave calendar", "leave", "calendar", "leave", "read"],
  ["Leave policies", "leave", "policies", "leave", "manage"],
  ["Request types", "requests", "types", "requests", "manage"],
  ["Projects", "time", "projects", "time", "manage"],
  ["Vacancy templates", "recruiting", "templates", "recruiting", "manage"],
  ["Nine-box matrix", "career", "matrix", "career", "manage"],
  ["Create a role", "admin/roles", "new", "role", "manage"],
];

export function workspaceSubpages(workspace: WorkspaceContext, destinations: WorkspaceDestination[]): WorkspaceSubpage[] {
  const base = `/w/${workspace.tenant.slug}`;
  return subpages.flatMap(([label, parent, segment, resource, action]) => {
    const href = `${base}/${parent}`;
    const root = destinations.find((destination) => destination.href === href);
    const allowed = action === "manage"
      ? hasTenantGrant(workspace, resource, action)
      : can(workspace, resource, action);
    return root && allowed ? [{ ...root, parent: href, href: `${href}/${segment}`, label }] : [];
  });
}
