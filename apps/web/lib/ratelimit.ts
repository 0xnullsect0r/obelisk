import "server-only";
import { db } from "./db";

/**
 * Fixed-window limiter in the shared SQLite (rate_limits table), so limits survive restarts.
 * Returns true when this attempt is allowed (and counts it).
 */
export function allow(key: string, max: number, windowSec: number): boolean {
  const t = Date.now();
  const d = db();
  d.exec("BEGIN IMMEDIATE");
  try {
    const row = d.prepare("SELECT count, reset_at FROM rate_limits WHERE key = ?").get(key) as { count: number; reset_at: number } | undefined;
    let ok: boolean;
    if (!row || row.reset_at <= t) {
      d.prepare("INSERT INTO rate_limits (key, count, reset_at) VALUES (?, 1, ?) ON CONFLICT(key) DO UPDATE SET count = 1, reset_at = excluded.reset_at").run(key, t + windowSec * 1000);
      ok = true;
    } else {
      d.prepare("UPDATE rate_limits SET count = count + 1 WHERE key = ?").run(key);
      ok = row.count + 1 <= max;
    }
    if (Math.random() < 0.01) d.prepare("DELETE FROM rate_limits WHERE reset_at <= ?").run(t);
    d.exec("COMMIT");
    return ok;
  } catch (e) {
    d.exec("ROLLBACK");
    throw e;
  }
}

export const resetLimit = (key: string) => db().prepare("DELETE FROM rate_limits WHERE key = ?").run(key);
