import { NextResponse, type NextRequest } from "next/server";
import { crossOrigin } from "@/lib/csrf";

/**
 * The gate in front of everything:
 * - every response gets a per-request nonce CSP;
 * - a mutating request with a foreign Origin is refused outright (the route wrapper in lib/api.ts
 *   then does the full CSRF check for cookie auth, plus authentication itself);
 * - app pages without a session cookie go to /login (the (app) layout checks the session in the DB).
 */
const PUBLIC_PAGES = new Set(["/login", "/setup"]);
const OPEN_FILES = new Set(["/favicon.ico", "/icon.svg", "/manifest.webmanifest", "/.well-known/assetlinks.json"]);

function csp(nonce: string): string {
  const dev = process.env.NODE_ENV !== "production";
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "media-src 'self' blob:",
    "font-src 'self'",
    "connect-src 'self'",
    "worker-src 'self' blob:",
    "manifest-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");
}

export function proxy(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
  const expected = new URL(process.env.OBELISK_PUBLIC_URL || "http://localhost:3000").origin;
  if (pathname.startsWith("/api/")) {
    if (crossOrigin(req.method, req.headers, expected)) return NextResponse.json({ error: "cross-site request refused" }, { status: 403 });
    // API responses are data/media, never documents: nothing in them may run if opened top-level.
    const res = NextResponse.next();
    res.headers.set("content-security-policy", "default-src 'none'; sandbox; frame-ancestors 'none'");
    res.headers.set("x-content-type-options", "nosniff");
    return res;
  }
  const nonce = btoa(crypto.randomUUID());
  const policy = csp(nonce);
  const pass = () => {
    const headers = new Headers(req.headers);
    headers.set("x-nonce", nonce);
    headers.set("content-security-policy", policy);
    const res = NextResponse.next({ request: { headers } });
    res.headers.set("content-security-policy", policy);
    return res;
  };
  if (PUBLIC_PAGES.has(pathname) || OPEN_FILES.has(pathname)) return pass();
  if (!req.cookies.get("__Host-obelisk")?.value) {
    // The address comes from OBELISK_PUBLIC_URL, never from the request's Host.
    return NextResponse.redirect(new URL(`/login?${new URLSearchParams({ next: pathname + search })}`, expected), 307);
  }
  return pass();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image).*)"],
};
