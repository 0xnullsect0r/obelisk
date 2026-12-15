import "server-only";
import { all, one, run } from "./db";
import { randomToken, sha256 } from "./crypto";

/**
 * Owner sessions: an opaque random id in the cookie, only its sha256 in `sessions`. 30-day sliding:
 * a session seen again more than an hour after its last touch gets a fresh 30 days (and cookie).
 */
export const SESSION_COOKIE = "__Host-obelisk";
export const SESSION_TTL_MS = 30 * 24 * 3600 * 1000;
const TOUCH_MS = 3600 * 1000;

export interface SessionRow {
  id_hash: string;
  created_at: number;
  last_seen_at: number;
  expires_at: number;
  user_agent: string | null;
  ip: string | null;
}

export function createSession(userAgent: string | null, ip: string | null): { id: string; expiresAt: number } {
  const id = randomToken(32);
  const t = Date.now();
  const expiresAt = t + SESSION_TTL_MS;
  run("INSERT INTO sessions (id_hash, created_at, last_seen_at, expires_at, user_agent, ip) VALUES (?, ?, ?, ?, ?, ?)", sha256(id), t, t, expiresAt, (userAgent ?? "").slice(0, 300), ip);
  return { id, expiresAt };
}

/** The live session for a cookie value; `slid` when its expiry was just pushed out. */
export function readSession(id: string | undefined, ip?: string | null): { session: SessionRow; slid: boolean } | null {
  if (!id || id.length > 100) return null;
  const h = sha256(id);
  const s = one<SessionRow>("SELECT * FROM sessions WHERE id_hash = ?", h);
  const t = Date.now();
  if (!s) return null;
  if (s.expires_at <= t) {
    run("DELETE FROM sessions WHERE id_hash = ?", h);
    return null;
  }
  if (t - s.last_seen_at > TOUCH_MS) {
    const exp = t + SESSION_TTL_MS;
    run("UPDATE sessions SET last_seen_at = ?, expires_at = ?, ip = COALESCE(?, ip) WHERE id_hash = ?", t, exp, ip ?? null, h);
    return { session: { ...s, last_seen_at: t, expires_at: exp }, slid: true };
  }
  return { session: s, slid: false };
}

export const listSessions = () => {
  run("DELETE FROM sessions WHERE expires_at <= ?", Date.now());
  return all<SessionRow>("SELECT * FROM sessions ORDER BY last_seen_at DESC");
};
export const revokeSession = (idHash: string) => Number(run("DELETE FROM sessions WHERE id_hash = ?", idHash).changes) > 0;
export const deleteSessionById = (id: string) => run("DELETE FROM sessions WHERE id_hash = ?", sha256(id));

export function sessionCookie(value: string, maxAgeSec: number) {
  return { name: SESSION_COOKIE, value, httpOnly: true, secure: true, sameSite: "lax" as const, path: "/", maxAge: maxAgeSec };
}
