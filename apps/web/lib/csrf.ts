/**
 * CSRF for cookie-authenticated requests: SameSite=Lax on the cookie plus this Origin check on every
 * mutating request. A browser always sends Origin on a POST/PUT/PATCH/DELETE fetch; when it is
 * missing we accept only Sec-Fetch-Site: same-origin. Bearer (device) requests skip this check:
 * a browser can't attach them cross-site. Pure (proxy.ts and the tests use it).
 */
export const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

export function csrfOk(method: string, h: Headers, expectedOrigin: string): boolean {
  if (SAFE_METHODS.has(method.toUpperCase())) return true;
  const origin = h.get("origin");
  if (origin) return origin === expectedOrigin;
  return h.get("sec-fetch-site") === "same-origin";
}

/** A cross-site Origin on a mutating request (refused before anything else; proxy.ts). */
export function crossOrigin(method: string, h: Headers, expectedOrigin: string): boolean {
  if (SAFE_METHODS.has(method.toUpperCase())) return false;
  const origin = h.get("origin");
  return !!origin && origin !== expectedOrigin;
}
