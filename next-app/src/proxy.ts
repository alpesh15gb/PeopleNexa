import { NextResponse, type NextRequest } from "next/server";
import { workspaceRequestPathHeader, workspaceReturnPath } from "./lib/sign-in-destination";

export function proxy(request: NextRequest) {
  const headers = new Headers(request.headers);
  const search = new URLSearchParams(request.nextUrl.searchParams);
  search.delete("_rsc");
  const target = workspaceReturnPath(request.nextUrl.pathname + (search.size ? `?${search}` : ""));
  if (target) headers.set(workspaceRequestPathHeader, target.href);
  else headers.delete(workspaceRequestPathHeader);
  return NextResponse.next({ request: { headers } });
}

export const config = { matcher: "/w/:path*" };
