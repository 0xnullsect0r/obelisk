import "server-only";
import { randomInt, randomUUID } from "node:crypto";
import { all, db, one, run } from "./db";
import { randomToken, sha256 } from "./crypto";
import { publicOrigin } from "./config";

/** Paired devices (the Android app): 256-bit bearer tokens, only sha256 stored. */
export const PAIRING_TTL_MS = 5 * 60 * 1000;
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export interface DeviceRow {
  id: string;
  name: string;
  platform: string | null;
  created_at: number;
  last_seen_at: number | null;
  revoked_at: number | null;
}

export const normalizeCode = (code: string) => code.toUpperCase().replace(/[^A-Z0-9]/g, "");

/** A short human code (XXXX-XXXX), valid 5 minutes, single use. */
export function createPairingCode(): { code: string; expiresAt: number; url: string } {
  const t = Date.now();
  run("DELETE FROM pairing_codes WHERE expires_at <= ? OR used_at IS NOT NULL", t);
  let raw = "";
  for (let i = 0; i < 8; i++) raw += ALPHABET[randomInt(ALPHABET.length)];
  const expiresAt = t + PAIRING_TTL_MS;
  run("INSERT INTO pairing_codes (code_hash, created_at, expires_at) VALUES (?, ?, ?)", sha256(raw), t, expiresAt);
  const code = `${raw.slice(0, 4)}-${raw.slice(4)}`;
  const url = `obelisk://pair?url=${encodeURIComponent(publicOrigin())}&code=${encodeURIComponent(code)}`;
  return { code, expiresAt, url };
}

/** Trades a valid code for a new device token. Null when unknown, used or expired. */
export function claimPairingCode(code: string, name: string, platform: string): { token: string; deviceId: string } | null {
  const h = sha256(normalizeCode(code));
  const t = Date.now();
  const d = db();
  d.exec("BEGIN IMMEDIATE");
  try {
    const used = d.prepare("UPDATE pairing_codes SET used_at = ? WHERE code_hash = ? AND used_at IS NULL AND expires_at > ?").run(t, h, t);
    if (Number(used.changes) !== 1) {
      d.exec("COMMIT");
      return null;
    }
    const token = "obd_" + randomToken(32);
    const deviceId = randomUUID();
    d.prepare("INSERT INTO devices (id, name, token_hash, platform, created_at) VALUES (?, ?, ?, ?, ?)").run(deviceId, name.slice(0, 80) || "Device", sha256(token), platform.slice(0, 40) || null, t);
    d.exec("COMMIT");
    return { token, deviceId };
  } catch (e) {
    d.exec("ROLLBACK");
    throw e;
  }
}

/** The (unrevoked) device behind a bearer token. */
export function deviceForToken(token: string): DeviceRow | null {
  if (!token || token.length > 200) return null;
  const row = one<DeviceRow>("SELECT id, name, platform, created_at, last_seen_at, revoked_at FROM devices WHERE token_hash = ? AND revoked_at IS NULL", sha256(token));
  if (!row) return null;
  const t = Date.now();
  if (!row.last_seen_at || t - row.last_seen_at > 60_000) run("UPDATE devices SET last_seen_at = ? WHERE id = ?", t, row.id);
  return row;
}

export const listDevices = () => all<DeviceRow>("SELECT id, name, platform, created_at, last_seen_at, revoked_at FROM devices WHERE revoked_at IS NULL ORDER BY created_at DESC");
export const revokeDevice = (id: string) => Number(run("UPDATE devices SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL", Date.now(), id).changes) > 0;
