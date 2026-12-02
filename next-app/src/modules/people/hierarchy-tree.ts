export type HierarchyEmployee = {
  id: string;
  managerId: string | null;
  firstName: string;
  lastName: string;
  employeeNumber: string;
  location: string;
  department: string;
  jobTitle: string;
  status: "ACTIVE" | "ON_LEAVE" | "INACTIVE";
};

type Hierarchy = {
  roots: string[];
  byId: Map<string, HierarchyEmployee>;
  reports: Map<string, string[]>;
  brokenIds: string[];
  depth: Map<string, number>;
};

export type ChartBranch<Person extends HierarchyEmployee> = {
  person: Person;
  children: ChartBranch<Person>[];
};

export function chartPreview<Person extends HierarchyEmployee>(
  person: Person, nodes: ReadonlyMap<string, Person>, reports: ReadonlyMap<string, string[]>, levels: number,
) {
  const root: ChartBranch<Person> = { person, children: [] };
  const queue = [{ branch: root, level: 1 }];
  const visited = new Set([person.id]);
  for (let index = 0; index < queue.length; index++) {
    const { branch, level } = queue[index];
    if (level >= levels) continue;
    const branchLimit = index === 0 ? 8 : 4;
    for (const id of reports.get(branch.person.id) ?? []) {
      if (branch.children.length >= branchLimit || queue.length >= 72) break;
      const child = nodes.get(id);
      if (!child || visited.has(id)) continue;
      const childBranch: ChartBranch<Person> = { person: child, children: [] };
      branch.children.push(childBranch);
      queue.push({ branch: childBranch, level: level + 1 });
      visited.add(id);
    }
  }
  return root;
}

function cycleMembers(byId: ReadonlyMap<string, HierarchyEmployee>) {
  const completed = new Set<string>();
  const members = new Set<string>();

  for (const employee of byId.values()) {
    if (completed.has(employee.id)) continue;

    const path: string[] = [];
    const positions = new Map<string, number>();
    let current: HierarchyEmployee | undefined = employee;

    while (current && !completed.has(current.id)) {
      const previousPosition = positions.get(current.id);
      if (previousPosition !== undefined) {
        for (const id of path.slice(previousPosition)) members.add(id);
        break;
      }

      positions.set(current.id, path.length);
      path.push(current.id);
      current = current.managerId === null ? undefined : byId.get(current.managerId);
    }

    for (const id of path) completed.add(id);
  }

  return members;
}

export function buildHierarchy(employees: readonly HierarchyEmployee[]): Hierarchy {
  const byId = new Map(employees.map((employee) => [employee.id, employee]));
  const reports = new Map<string, string[]>([...byId.keys()].map((id) => [id, []]));
  const cycles = cycleMembers(byId);
  const roots: string[] = [];
  const brokenIds: string[] = [];

  for (const { id, managerId } of byId.values()) {
    const managerReports = managerId === null ? undefined : reports.get(managerId);
    if (managerReports && !cycles.has(id)) {
      managerReports.push(id);
    } else {
      roots.push(id);
      if (managerId !== null) brokenIds.push(id);
    }
  }

  const depth = new Map<string, number>();
  const queue = roots.slice();
  for (const id of roots) depth.set(id, 0);

  for (let index = 0; index < queue.length; index++) {
    const id = queue[index];
    const childDepth = depth.get(id)! + 1;
    for (const reportId of reports.get(id)!) {
      depth.set(reportId, childDepth);
      queue.push(reportId);
    }
  }

  return { roots, byId, reports, brokenIds, depth };
}
