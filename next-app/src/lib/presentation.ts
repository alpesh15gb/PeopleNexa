export function initials(name: string) {
  return name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase()).join("") || "?";
}

export function employeeStatus(status: string) {
  if (status === "ACTIVE") return "Active";
  if (status === "ON_LEAVE") return "On leave";
  return "Inactive";
}

export function employeeDate(value: Date | null) {
  if (!value) return "Not recorded";
  return new Intl.DateTimeFormat("en-US", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(value);
}
