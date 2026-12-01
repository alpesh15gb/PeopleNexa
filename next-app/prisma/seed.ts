import "dotenv/config";
import { randomBytes, scryptSync } from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import {
  type EmployeeStatus,
  type EmploymentType,
  type GrantScope,
  PrismaClient,
} from "@prisma/client";
import { workspaceGrants } from "./workspace-grants";

const connectionString = process.env.DATABASE_URL;
if (!connectionString) throw new Error("DATABASE_URL is required to seed the database.");

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString }) });
const demoPassword = process.env.SEED_DEMO_PASSWORD ?? "NorthstarDemo!42";

type RoleKey = "ADMIN" | "HR" | "MANAGER" | "EMPLOYEE" | "RECRUITER" | "CASE_REVIEWER";
type SeedEmployee = {
  index: number;
  firstName: string;
  lastName: string;
  workEmail: string;
  department: string;
  jobTitle: string;
  location: string;
  startDate: string;
  role?: RoleKey;
  managerIndex?: number;
  employmentType?: EmploymentType;
  status?: EmployeeStatus;
};

const roleDefinitions: {
  key: RoleKey;
  name: string;
  description: string;
  grants: Array<[resource: string, action: string, scope: GrantScope]>;
}[] = [
  {
    key: "ADMIN",
    name: "Administrator",
    description:
      "Manages the employee directory, permissions, and audit history.",
    grants: [
      ["employee", "read", "ALL"],
      ["employee", "write", "ALL"],
      ["employee", "private", "ALL"],
      ["role", "manage", "ALL"],
      ["audit", "read", "ALL"],
    ],
  },
  {
    key: "HR",
    name: "HR Partner",
    description: "Manages employee records and private contact information.",
    grants: [
      ["employee", "read", "ALL"],
      ["employee", "write", "ALL"],
      ["employee", "private", "ALL"],
    ],
  },
  {
    key: "MANAGER",
    name: "Manager",
    description:
      "Views their own profile and the profiles of their direct reports.",
    grants: [
      ["employee", "read", "DIRECT_REPORTS"],
      ["employee", "read", "SELF"],
      ["employee", "private", "SELF"],
    ],
  },
  {
    key: "EMPLOYEE",
    name: "Employee",
    description:
      "Views their own employee profile and private contact information.",
    grants: [
      ["employee", "read", "SELF"],
      ["employee", "private", "SELF"],
    ],
  },
  {
    key: "RECRUITER",
    name: "Recruiter",
    description: "Manages vacancies, candidate progression, and onboarding.",
    grants: [
      ["employee", "read", "SELF"],
      ["employee", "private", "SELF"],
    ],
  },
  {
    key: "CASE_REVIEWER",
    name: "Confidential case reviewer",
    description: "Reviews employee feedback and gathers findings for assigned cases.",
    grants: [
      ["employee", "read", "SELF"],
      ["employee", "private", "SELF"],
    ],
  },
];

const northstarEmployees: SeedEmployee[] = [
  {
    index: 1,
    firstName: "Maya",
    lastName: "Chen",
    workEmail: "admin@northstar.test",
    department: "Operations",
    jobTitle: "Head of Operations",
    location: "New York",
    startDate: "2021-02-08",
    role: "ADMIN",
  },
  {
    index: 2,
    firstName: "Jordan",
    lastName: "Patel",
    workEmail: "manager@northstar.test",
    department: "Product",
    jobTitle: "Product Lead",
    location: "Toronto",
    startDate: "2022-05-16",
    role: "MANAGER",
    managerIndex: 1,
  },
  {
    index: 3,
    firstName: "Avery",
    lastName: "Morgan",
    workEmail: "employee@northstar.test",
    department: "Product",
    jobTitle: "Product Designer",
    location: "Toronto",
    startDate: "2024-04-15",
    role: "EMPLOYEE",
    managerIndex: 2,
  },
  {
    index: 4,
    firstName: "Sofia",
    lastName: "Reyes",
    workEmail: "hr@northstar.test",
    department: "People",
    jobTitle: "People Partner",
    location: "New York",
    startDate: "2023-01-09",
    role: "HR",
    managerIndex: 1,
  },
  {
    index: 5,
    firstName: "Noah",
    lastName: "Williams",
    workEmail: "noah.williams@northstar.test",
    department: "Product",
    jobTitle: "UX Researcher",
    location: "Remote",
    startDate: "2024-09-03",
    managerIndex: 2,
  },
  {
    index: 6,
    firstName: "Priya",
    lastName: "Nair",
    workEmail: "priya.nair@northstar.test",
    department: "Engineering",
    jobTitle: "Engineering Lead",
    location: "London",
    startDate: "2022-11-28",
    managerIndex: 1,
  },
  {
    index: 7,
    firstName: "Leo",
    lastName: "Kim",
    workEmail: "leo.kim@northstar.test",
    department: "Engineering",
    jobTitle: "Platform Engineer",
    location: "London",
    startDate: "2023-07-10",
    managerIndex: 6,
    status: "ON_LEAVE",
  },
  {
    index: 8,
    firstName: "Amara",
    lastName: "Okafor",
    workEmail: "amara.okafor@northstar.test",
    department: "Marketing",
    jobTitle: "Content Strategist",
    location: "Remote",
    startDate: "2025-02-03",
    managerIndex: 1,
    employmentType: "PART_TIME",
  },
  {
    index: 9,
    firstName: "Luca",
    lastName: "Romano",
    workEmail: "luca.romano@northstar.test",
    department: "Operations",
    jobTitle: "Operations Analyst",
    location: "New York",
    startDate: "2024-08-26",
    managerIndex: 1,
    employmentType: "CONTRACT",
    status: "INACTIVE",
  },
  {
    index: 10,
    firstName: "Elena",
    lastName: "Garcia",
    workEmail: "elena.garcia@northstar.test",
    department: "Product",
    jobTitle: "Design Intern",
    location: "Toronto",
    startDate: "2026-09-08",
    managerIndex: 2,
    employmentType: "INTERN",
  },
];

const harborEmployees: SeedEmployee[] = [
  {
    index: 1,
    firstName: "Samira",
    lastName: "Brooks",
    workEmail: "admin@harbor.test",
    department: "Operations",
    jobTitle: "Studio Director",
    location: "Boston",
    startDate: "2020-10-05",
    role: "ADMIN",
  },
  {
    index: 2,
    firstName: "Theo",
    lastName: "Ellis",
    workEmail: "theo.ellis@harbor.test",
    department: "Strategy",
    jobTitle: "Strategist",
    location: "Boston",
    startDate: "2024-05-06",
    managerIndex: 1,
  },
];

const workspaces = [
  {
    offset: 1000,
    slug: "northstar",
    name: "People Nexa Demo",
    employeePrefix: "NS",
    employees: northstarEmployees,
  },
  {
    offset: 2000,
    slug: "harbor",
    name: "Harbor Collective",
    employeePrefix: "HC",
    employees: harborEmployees,
  },
];

function seedId(index: number) {
  return `d37aea7f-6c33-40d2-850e-${String(index).padStart(12, "0")}`;
}

function hashPassword(password: string) {
  const salt = randomBytes(16).toString("hex");
  const hash = scryptSync(password, salt, 64).toString("hex");
  return `scrypt$${salt}$${hash}`;
}

async function main() {
  const passwordHashes = new Map<string, string>();
  for (const { employees } of workspaces) {
    for (const person of employees) {
      if (person.role)
        passwordHashes.set(person.workEmail, hashPassword(demoPassword));
    }
  }

  await prisma.$transaction(
    async (tx) => {
      for (const workspace of workspaces) {
        const tenant = await tx.tenant.upsert({
          where: { slug: workspace.slug },
          create: {
            id: seedId(workspace.offset),
            slug: workspace.slug,
            name: workspace.name,
          },
          update: {},
        });

        for (const [name, annualMinutes] of [["Annual Leave", 9600], ["Sick Leave", 4800]] as const) {
          await tx.leaveType.upsert({
            where: { tenantId_name: { tenantId: tenant.id, name } },
            create: { tenantId: tenant.id, name, annualMinutes, allowHalfDays: true },
            update: {},
          });
        }
        for (const definition of [
          { name: "General Support", kind: "GENERAL" as const, requiresApproval: false, instructions: "Describe the support you need." },
          { name: "Hiring Requisition", kind: "HIRING" as const, requiresApproval: true, instructions: "Include the business need, role and target start date." },
        ]) {
          await tx.requestType.upsert({
            where: { tenantId_name: { tenantId: tenant.id, name: definition.name } },
            create: { tenantId: tenant.id, ...definition },
            update: {},
          });
        }
        await tx.workProject.upsert({
          where: { tenantId_name: { tenantId: tenant.id, name: "Internal operations" } },
          create: { tenantId: tenant.id, name: "Internal operations" },
          update: {},
        });

        const roleIds = new Map<RoleKey, string>();
        for (const [index, definition] of roleDefinitions.entries()) {
          const role = await tx.role.upsert({
            where: {
              tenantId_key: { tenantId: tenant.id, key: definition.key },
            },
            create: {
              id: seedId(workspace.offset + 10 + index),
              tenantId: tenant.id,
              key: definition.key,
              name: definition.name,
              description: definition.description,
            },
            update: {},
          });
          await tx.roleGrant.createMany({
            data: [...definition.grants, ...workspaceGrants[definition.key]].map(([resource, action, scope]) => ({
              tenantId: tenant.id,
              roleId: role.id,
              resource,
              action,
              scope,
            })),
            skipDuplicates: true,
          });
          roleIds.set(definition.key, role.id);
        }

        const employeeIds = new Map<number, string>();
        let adminId: string | undefined;
        for (const person of workspace.employees) {
          const employeeNumber = `${workspace.employeePrefix}-${String(100 + person.index).padStart(4, "0")}`;
          const managerId = person.managerIndex
            ? employeeIds.get(person.managerIndex)
            : undefined;
          if (person.managerIndex && !managerId)
            throw new Error(`Missing seed manager for ${employeeNumber}`);

          const employee = await tx.employee.upsert({
            where: {
              tenantId_employeeNumber: { tenantId: tenant.id, employeeNumber },
            },
            create: {
              id: seedId(workspace.offset + 100 + person.index),
              tenantId: tenant.id,
              employeeNumber,
              firstName: person.firstName,
              lastName: person.lastName,
              workEmail: person.workEmail,
              personalEmail:
                `${person.firstName}.${person.lastName}`.toLowerCase() +
                `@${workspace.slug}-contact.test`,
              phone: `+1 212 555 01${String(person.index).padStart(2, "0")}`,
              department: person.department,
              jobTitle: person.jobTitle,
              location: person.location,
              managerId,
              employmentType: person.employmentType ?? "FULL_TIME",
              status: person.status ?? "ACTIVE",
              startDate: new Date(`${person.startDate}T00:00:00.000Z`),
            },
            update: {},
          });
          employeeIds.set(person.index, employee.id);

          if (person.role) {
            const roleId = roleIds.get(person.role);
            if (!roleId) throw new Error(`Missing seed role ${person.role}`);
            const passwordHash = passwordHashes.get(person.workEmail);
            if (!passwordHash)
              throw new Error(`Missing seed password for ${person.workEmail}`);

            const user = await tx.user.upsert({
              where: { email: person.workEmail },
              create: {
                id: seedId(workspace.offset + 200 + person.index),
                email: person.workEmail,
                name: `${person.firstName} ${person.lastName}`,
                passwordHash,
              },
              update: process.env.SEED_DEMO_PASSWORD ? { passwordHash } : {},
            });
            await tx.membership.upsert({
              where: {
                tenantId_userId: { tenantId: tenant.id, userId: user.id },
              },
              create: {
                id: seedId(workspace.offset + 300 + person.index),
                tenantId: tenant.id,
                userId: user.id,
                roleId,
                employeeId: employee.id,
              },
              update: {},
            });
            if (person.role === "ADMIN") adminId = user.id;
          }
        }

        const actorId = adminId;
        if (!actorId)
          throw new Error(`Missing seed administrator for ${workspace.slug}`);
        const auditEmployees = workspace.employees.slice(0, 3);
        await tx.auditEvent.createMany({
          data: auditEmployees.map((person, index) => {
            const entityId = employeeIds.get(person.index);
            if (!entityId)
              throw new Error(
                `Missing seed audit employee for ${workspace.slug}`,
              );

            return {
              id: seedId(workspace.offset + 400 + index),
              tenantId: tenant.id,
              actorId,
              entityType: "employee",
              entityId,
              action: "employee.created",
              summary: `Added ${person.firstName} ${person.lastName} to the employee directory.`,
              createdAt: new Date(`2026-11-${24 + index}T15:00:00.000Z`),
            };
          }),
          skipDuplicates: true,
        });
      }
    },
    { timeout: 20_000 },
  );
}

main()
  .catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
