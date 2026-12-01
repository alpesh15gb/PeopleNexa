import { employeeStatuses } from "@/modules/people/employee";

type SearchParams = Record<string, string | string[] | undefined>;

function readParam(value: SearchParams[string], max = 120) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

export function directoryFilters(query: SearchParams) {
  const requestedSort = readParam(query.sort, 20);
  const requestedStatus = readParam(query.status, 20);
  const requestedPage = typeof query.page === "string" ? query.page.trim() : "";
  const sort: "name" | "name-desc" | "recent" = requestedSort === "name-desc" || requestedSort === "recent" ? requestedSort : "name";

  return {
    search: readParam(query.q),
    department: readParam(query.department),
    location: readParam(query.location),
    status: employeeStatuses.find((status) => status === requestedStatus),
    sort,
    page: /^[1-9]\d{0,8}$/.test(requestedPage) ? Number(requestedPage) : 1,
  };
}

export function directoryQuery({ search, department, location, status, sort, page }: ReturnType<typeof directoryFilters>) {
  const query = new URLSearchParams();
  if (search) query.set("q", search);
  if (department) query.set("department", department);
  if (location) query.set("location", location);
  if (status) query.set("status", status);
  if (sort !== "name") query.set("sort", sort);
  if (page > 1) query.set("page", String(page));
  return query.toString();
}

export function readDirectoryContext(value: unknown) {
  if (typeof value !== "string" || value.length > 4096) return "";
  return directoryQuery(directoryFilters(Object.fromEntries(new URLSearchParams(value))));
}

export function profileTab(value: unknown) {
  return value === "employment" || value === "contact" ? value : "overview";
}

export function directoryHref(path: string, query: string) {
  return query ? `${path}?${query}` : path;
}

export function employeeHref(path: string, directory: string, tab = profileTab(undefined)) {
  const query = new URLSearchParams();
  if (directory) query.set("directory", directory);
  if (tab !== "overview") query.set("tab", tab);
  return directoryHref(path, query.toString());
}
