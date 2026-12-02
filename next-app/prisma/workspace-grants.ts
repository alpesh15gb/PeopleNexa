import type { GrantScope } from "@prisma/client";

type Grant = [resource: string, action: string, scope: GrantScope];

export const managerEmployeeGrants = [
  ["employee", "read", "DIRECT_REPORTS"],
  ["employee", "read", "SELF"],
  ["employee", "private", "SELF"],
] satisfies Grant[];

export const legacyLocationManagerRoleKey = "LEGACY_LOCATION_MANAGER";
export const legacyLocationManagerGrants = [
  ["employee", "read", "LOCATION"],
  ["attendance", "read", "LOCATION"],
  ["attendance", "approve", "LOCATION"],
] satisfies Grant[];

const workforce = ["leave", "requests", "time", "attendance", "roster"];
const development = ["onboarding", "training", "goals", "performance", "pulse", "career"];
const selfService = [...workforce, ...development, "surveys", "voice", "discipline", "apps"];
const reviewable = ["leave", "requests", "time", "attendance", "goals", "performance", "pulse", "career", "training", "onboarding"];
const administrator = [...new Set([...selfService, "recruiting", "reports", "integrations", "organization", "invitations"])];
const hr = [...workforce, ...development, "recruiting", "reports", "surveys", "discipline"];

function all(resources: string[], actions: string[]): Grant[] {
  return resources.flatMap((resource) => actions.map((action): Grant => [resource, action, "ALL"]));
}

function scoped(resources: string[], action: string, scope: GrantScope): Grant[] {
  return resources.map((resource): Grant => [resource, action, scope]);
}

export const workspaceGrants: Record<"ADMIN" | "HR" | "MANAGER" | "EMPLOYEE" | "RECRUITER" | "CASE_REVIEWER", Grant[]> = {
  ADMIN: [...all(administrator, ["read", "manage", "approve"]), ["payroll", "manage", "ALL"]],
  HR: [...all(hr, ["read", "manage", "approve"]), ...scoped(["voice", "apps"], "read", "SELF")],
  MANAGER: [
    ...scoped(selfService, "read", "SELF"),
    ...scoped([...reviewable, "reports"], "read", "DIRECT_REPORTS"),
    ...scoped(reviewable, "approve", "DIRECT_REPORTS"),
    ["reports", "read", "SELF"],
  ],
  EMPLOYEE: scoped(selfService, "read", "SELF"),
  RECRUITER: [...scoped(selfService, "read", "SELF"), ...all(["recruiting", "onboarding"], ["read", "manage"])],
  CASE_REVIEWER: [...scoped(selfService, "read", "SELF"), ...scoped(["discipline"], "approve", "SELF"), ["voice", "manage", "ALL"]],
};
