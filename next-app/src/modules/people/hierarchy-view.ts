import "server-only";

import { notFound, redirect } from "next/navigation";
import { seesOnlyOwnRecord } from "@/lib/workspace-navigation";
import { can, employeeWhere, hasTenantGrant } from "@/lib/access";
import { requireWorkspace } from "@/lib/auth";
import { db } from "@/lib/db";
import { isRecordId } from "./employee";
import { buildHierarchy, chartPreview, type HierarchyEmployee } from "./hierarchy-tree";
import { canEditReporting } from "./reporting";

type Login = { status: "active" | "pending" | "none" | "suspended" | "password-change" | "needs-email"; role?: string; url?: string };
export type HierarchyNode = HierarchyEmployee & {
  version: number;
  reportingGroup: string | null;
  reportCount: number;
  broken: boolean;
  login: Login | null;
};

const PEOPLE_PER_PAGE = 12;

export async function getHierarchyPage(slug: string, query: {
  person?: string; q?: string; location?: string; department?: string; page?: string; inactive?: string; levels?: string;
}) {
  const context = await requireWorkspace(slug);
  if (!can(context, "employee", "read")) notFound();
  if (seesOnlyOwnRecord(context)) redirect(`/w/${context.tenant.slug}/people/${context.membership.employeeId}`);
  const tenantId = context.tenant.id;
  const base = `/w/${context.tenant.slug}`;
  const scope = employeeWhere(context);
  const companyScope = hasTenantGrant(context, "employee", "read");
  const canEdit = canEditReporting(context);
  const canInvite = hasTenantGrant(context, "invitations", "manage");
  const canManageRoles = hasTenantGrant(context, "role", "manage");
  const canSeeLogins = canInvite || canManageRoles;
  const showInactive = query.inactive === "1";
  const levels = query.levels === "2" ? 2 : query.levels === "4" ? 4 : 3;
  const [employees, memberships, invitations] = await Promise.all([
    db.employee.findMany({
      where: scope,
      select: {
        id: true, managerId: true, firstName: true, lastName: true, employeeNumber: true,
        location: true, department: true, jobTitle: true, status: true, version: true, reportingGroup: true,
        workEmail: canSeeLogins,
      },
      orderBy: [{ firstName: "asc" }, { lastName: "asc" }, { employeeNumber: "asc" }],
    }),
    canSeeLogins ? db.membership.findMany({
      where: { tenantId, employee: { is: scope } },
      select: {
        id: true, employeeId: true, role: { select: { name: true } },
        user: { select: { mustChangePassword: true, legacyLoginDisabled: true } },
      },
    }) : [],
    canInvite ? db.employeeInvitation.findMany({
      where: { tenantId, employee: scope, acceptedAt: null, revokedAt: null, expiresAt: { gt: new Date() } },
      select: { employeeId: true, role: { select: { name: true } } },
    }) : [],
  ]);

  const memberByPerson = new Map(memberships.map((member) => [member.employeeId, member]));
  const pendingByPerson = new Map(invitations.map((invite) => [invite.employeeId, invite]));
  const accessibleIds = new Set(employees.map((employee) => employee.id));
  const scopedEmployees = companyScope ? employees : employees.map((employee) => ({
    ...employee, managerId: employee.managerId && accessibleIds.has(employee.managerId) ? employee.managerId : null,
  }));
  const fullGraph = buildHierarchy(scopedEmployees);
  const brokenIds = new Set(fullGraph.brokenIds);
  const eligible = scopedEmployees.filter((employee) => showInactive || employee.status !== "INACTIVE");
  const visibleIds = new Set(eligible.map((employee) => employee.id));
  // Keep inactive managers on the path to a currently visible employee.
  for (const employee of eligible) {
    let id = employee.managerId;
    while (id && !visibleIds.has(id)) {
      const manager = fullGraph.byId.get(id);
      if (!manager) break;
      visibleIds.add(id);
      id = brokenIds.has(id) ? null : manager.managerId;
    }
  }
  const loginFor = (employee: HierarchyEmployee, workEmail: string | null | undefined): Login | null => {
    if (!canSeeLogins) return null;
    const member = memberByPerson.get(employee.id);
    if (member) return {
      status: employee.status === "INACTIVE" || member.user.legacyLoginDisabled ? "suspended"
        : member.user.mustChangePassword ? "password-change" : "active",
      role: canManageRoles ? member.role.name : undefined,
      url: canManageRoles ? `${base}/admin/roles#member-${member.id}` : undefined,
    };
    const invite = pendingByPerson.get(employee.id);
    if (employee.status === "INACTIVE") return { status: "suspended" };
    if (!invite && (!workEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(workEmail))) return {
      status: "needs-email", url: canEdit ? `${base}/people/${employee.id}/edit` : undefined,
    };
    const url = canInvite ? `${base}/admin/invitations?employee=${employee.id}` : undefined;
    return invite ? { status: "pending", role: invite.role.name, url } : { status: "none", url };
  };
  const nodes = new Map<string, HierarchyNode>();
  for (const { workEmail, ...employee } of scopedEmployees) {
    if (!visibleIds.has(employee.id)) continue;
    const broken = brokenIds.has(employee.id);
    const managerId = !broken && employee.managerId && visibleIds.has(employee.managerId) ? employee.managerId : null;
    nodes.set(employee.id, {
      ...employee, managerId, broken, login: loginFor(employee, workEmail),
      reportCount: (fullGraph.reports.get(employee.id) ?? []).filter((id) => visibleIds.has(id)).length,
    });
  }

  const rootNodes = fullGraph.roots.flatMap((id) => {
    const node = nodes.get(id);
    return node ? [node] : [];
  });
  const defaultRoot = rootNodes.reduce<HierarchyNode | null>((best, node) =>
    !best || node.reportCount > best.reportCount ? node : best, null);
  const requestedPerson = query.person && isRecordId(query.person) ? nodes.get(query.person) : undefined;
  const self = context.membership.employeeId && !companyScope ? nodes.get(context.membership.employeeId) : undefined;
  const person = requestedPerson ?? self ?? defaultRoot;
  const chart = person ? chartPreview(person, nodes, fullGraph.reports, levels) : null;
  const parent = person?.managerId ? nodes.get(person.managerId) ?? null : null;
  const parents: HierarchyNode[] = [];
  for (let ancestor = parent; ancestor; ancestor = ancestor.managerId ? nodes.get(ancestor.managerId) ?? null : null) {
    parents.push(ancestor);
  }
  parents.reverse();
  const reportIds = person ? fullGraph.reports.get(person.id) ?? [] : [];
  const reports = reportIds.flatMap((id) => {
    const node = nodes.get(id);
    return node ? [node] : [];
  });

  const departmentChoices = [...new Set(eligible.map((employee) => employee.department).filter(Boolean))].sort();
  const locationChoices = [...new Set(eligible.map((employee) => employee.location).filter(Boolean))].sort();
  const q = query.q?.trim().slice(0, 100) ?? "";
  const location = query.location && locationChoices.includes(query.location) ? query.location : "";
  const department = query.department && departmentChoices.includes(query.department) ? query.department : "";
  const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
  const results = eligible.filter((employee) => {
    if ((location && employee.location !== location) || (department && employee.department !== department)) return false;
    const searchable = [employee.firstName, employee.lastName, employee.employeeNumber, employee.jobTitle, employee.location, employee.department].join(" ").toLowerCase();
    return terms.every((term) => searchable.includes(term));
  });
  const pages = Math.max(1, Math.ceil(results.length / PEOPLE_PER_PAGE));
  const requestedPage = Number(query.page);
  const page = Number.isSafeInteger(requestedPage) ? Math.min(pages, Math.max(1, requestedPage)) : 1;

  let managerChoices: Array<{ id: string; name: string; label: string }> = [];
  if (canEdit && person) {
    const excluded = new Set(fullGraph.brokenIds);
    const descendants = [person.id, ...fullGraph.brokenIds];
    for (let index = 0; index < descendants.length; index++) {
      const id = descendants[index];
      excluded.add(id);
      for (const child of fullGraph.reports.get(id) ?? []) {
        if (!excluded.has(child)) {
          excluded.add(child);
          descendants.push(child);
        }
      }
    }
    managerChoices = scopedEmployees.flatMap((employee) => {
      if (employee.status === "INACTIVE" || excluded.has(employee.id)) return [];
      const name = `${employee.firstName} ${employee.lastName}`;
      return [{ id: employee.id, name, label: [name, employee.jobTitle, employee.location, employee.employeeNumber].filter(Boolean).join(" · ") }];
    });
  }

  return {
    companyName: context.tenant.name, companyScope, canEdit, canAdd: hasTenantGrant(context, "employee", "write"),
    summary: { people: eligible.length, roots: rootNodes.length, located: locationChoices.length },
    person, parent, parents, reports: reports.slice(0, 60), reportsTotal: reports.length, roots: rootNodes.slice(0, 18), chart, levels,
    results: results.slice((page - 1) * PEOPLE_PER_PAGE, page * PEOPLE_PER_PAGE).map((employee) => nodes.get(employee.id)!),
    total: results.length, page, pages, locations: locationChoices, departments: departmentChoices,
    q, location, department, showInactive, managerChoices,
  };
}
