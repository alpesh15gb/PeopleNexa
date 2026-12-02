export const workspaceRequestPathHeader = "x-people-nexa-workspace-path";

export function workspaceReturnPath(value: unknown) {
  if (typeof value !== "string" || value.length > 2048 || /[\\\u0000-\u001f\u007f]/u.test(value)) return null;
  const pathname = value.split(/[?#]/u, 1)[0];
  const match = /^\/w\/([a-z0-9][a-z0-9_-]{0,119})(?:\/[a-z0-9_-]+)*\/?$/iu.exec(pathname);
  if (!match) return null;
  return { href: value, slug: match[1] };
}

export function signInHref(next: unknown, passwordChanged = false) {
  const query = new URLSearchParams();
  const target = workspaceReturnPath(next);
  if (target) query.set("next", target.href);
  if (passwordChanged) query.set("passwordChanged", "1");
  return query.size ? `/login?${query}` : "/login";
}

export function passwordChangeHref(next: unknown) {
  const target = workspaceReturnPath(next);
  return target ? `/change-password?${new URLSearchParams({ next: target.href })}` : "/change-password";
}
