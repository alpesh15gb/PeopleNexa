import { validId } from "./server";

export function goalReturnQuery(form: FormData) {
  const query = new URLSearchParams();
  const employee = form.get("employee filter");
  const type = form.get("goal filter");
  if (typeof employee === "string" && validId(employee)) query.set("employee", employee);
  if (type === "goals" || type === "okrs") query.set("type", type);
  return query;
}
