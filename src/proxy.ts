import { NextResponse, type NextRequest } from "next/server";
import { buildCsp, newNonce } from "@/lib/csp";

/** Runs before every page request: issues a fresh nonce and sets the CSP on the request (so Next tags its scripts) and the response. */
export function proxy(request: NextRequest) {
  const nonce = newNonce();
  const csp = buildCsp(nonce, process.env.NODE_ENV === "development");
  const headers = new Headers(request.headers);
  headers.set("x-nonce", nonce);
  headers.set("Content-Security-Policy", csp);
  const response = NextResponse.next({ request: { headers } });
  response.headers.set("Content-Security-Policy", csp);
  return response;
}

export const config = {
  // Pages only: static assets, images and the API (which gets its own locked-down policy in next.config.ts) are skipped.
  matcher: [{ source: "/((?!api/|_next/static|_next/image|favicon.ico|icons/|brand/|sw\.js|offline\.).*)", missing: [{ type: "header", key: "next-router-prefetch" }, { type: "header", key: "purpose", value: "prefetch" }] }],
};