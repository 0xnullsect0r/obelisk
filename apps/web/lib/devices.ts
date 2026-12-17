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
  /** Set for a watch: the phone that set it up (POST /devices/watch). */
  parent_id: string | null;
}

const COLS = "d.id, d.name, d.platform, d.created_at, d.last_seen_at, d.revoked_at, d.parent_id";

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

/**
 * The (unrevoked) device behind a bearer token. A watch also needs its phone unrevoked (revoking
 * the phone revokes the watch row too; this is the second line of defence).
 */
export function deviceForToken(token: string): DeviceRow | null {
  if (!token || token.length > 200) return null;
  const row = one<DeviceRow>(
    `SELECT ${COLS} FROM devices d LEFT JOIN devices p ON p.id = d.parent_id
     WHERE d.token_hash = ? AND d.revoked_at IS NULL AND (d.parent_id IS NULL OR (p.id IS NOT NULL AND p.revoked_at IS NULL))`,
    sha256(token),
  );
  if (!row) return null;
  const t = Date.now();
  if (!row.last_seen_at || t - row.last_seen_at > 60_000) run("UPDATE devices SET last_seen_at = ? WHERE id = ?", t, row.id);
  return row;
}

export const listDevices = () => all<DeviceRow>(`SELECT ${COLS} FROM devices d WHERE d.revoked_at IS NULL ORDER BY d.created_at DESC`);

/** Revokes a device and, for a phone, its watch. False when unknown or already revoked. */
export function revokeDevice(id: string): boolean {
  const d = db();
  const t = Date.now();
  d.exec("BEGIN IMMEDIATE");
  try {
    const n = Number(d.prepare("UPDATE devices SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL").run(t, id).changes);
    if (n > 0) d.prepare("UPDATE devices SET revoked_at = ? WHERE parent_id = ? AND revoked_at IS NULL").run(t, id);
    d.exec("COMMIT");
    return n > 0;
  } catch (e) {
    d.exec("ROLLBACK");
    throw e;
  }
}

export class WatchSetupError extends Error {}

/**
 * Settings → Set up watch on the phone (PLAN §19): a new device for the calling phone's watch,
 * "<phone name> watch", platform "wear", linked to the phone. At most one active watch per phone:
 * the previous one is revoked. Only a top-level device (a phone paired with a code) may do this;
 * a watch can never mint devices. The token is returned once and stored hashed.
 */
export function createWatchDevice(parent: DeviceRow): { token: string; deviceId: string; name: string } {
  if (parent.parent_id !== null) throw new WatchSetupError("a watch can't set up devices");
  const t = Date.now();
  const d = db();
  d.exec("BEGIN IMMEDIATE");
  try {
    // Re-check inside the transaction: the phone must still be active and top-level.
    const p = d.prepare("SELECT id, name, parent_id FROM devices WHERE id = ? AND revoked_at IS NULL").get(parent.id) as { id: string; name: string; parent_id: string | null } | undefined;
    if (!p || p.parent_id !== null) throw new WatchSetupError("this device can't set up a watch");
    d.prepare("UPDATE devices SET revoked_at = ? WHERE parent_id = ? AND revoked_at IS NULL").run(t, p.id);
    const token = "obd_" + randomToken(32);
    const deviceId = randomUUID();
    const name = `${p.name.slice(0, 74)} watch`;
    d.prepare("INSERT INTO devices (id, name, token_hash, platform, created_at, parent_id) VALUES (?, ?, ?, 'wear', ?, ?)").run(deviceId, name, sha256(token), t, p.id);
    d.exec("COMMIT");
    return { token, deviceId, name };
  } catch (e) {
    d.exec("ROLLBACK");
    throw e;
  }
}
