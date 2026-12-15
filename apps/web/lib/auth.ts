import "server-only";
import { readSession, SESSION_COOKIE } from "./session";
import { deviceForToken, type DeviceRow } from "./devices";

export type Principal =
  | { kind: "owner"; sessionHash: string; sessionId: string; slid: boolean; expiresAt: number }
  | { kind: "device"; device: DeviceRow };

export function cookieValue(h: Headers, name: string): string | undefined {
  for (const part of (h.get("cookie") ?? "").split(";")) {
    const i = part.indexOf("=");
    if (i > 0 && part.slice(0, i).trim() === name) {
      try {
        return decodeURIComponent(part.slice(i + 1).trim());
      } catch {
        return undefined;
      }
    }
  }
  return undefined;
}

export const bearer = (h: Headers): string | null => {
  const v = h.get("authorization");
  return v && /^Bearer\s+/i.test(v) ? v.replace(/^Bearer\s+/i, "").trim() : null;
};

/**
 * Who is calling: a device bearer token (if an Authorization header is present it alone decides,
 * cookies are ignored) or the owner's session cookie.
 */
export function principalFrom(h: Headers, ip?: string | null): Principal | null {
  const tok = bearer(h);
  if (tok !== null) {
    const device = deviceForToken(tok);
    return device ? { kind: "device", device } : null;
  }
  const sid = cookieValue(h, SESSION_COOKIE);
  const s = readSession(sid, ip);
  if (!s || !sid) return null;
  return { kind: "owner", sessionHash: s.session.id_hash, sessionId: sid, slid: s.slid, expiresAt: s.session.expires_at };
}
