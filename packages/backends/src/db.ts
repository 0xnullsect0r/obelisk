// Shared SQLite (node:sqlite) for obelisk-web and obelisk-worker. WAL mode, one file:
// $OBELISK_DB (/appdata/obelisk/obelisk.db). Both processes call openDb(); migrations are idempotent.
import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";

const MIGRATIONS: string[] = [
  // 1: core
  `CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
   -- owner auth (web)
   CREATE TABLE IF NOT EXISTS passkeys (
     id TEXT PRIMARY KEY, public_key BLOB NOT NULL, counter INTEGER NOT NULL DEFAULT 0,
     transports TEXT, name TEXT NOT NULL, created_at INTEGER NOT NULL, last_used_at INTEGER);
   CREATE TABLE IF NOT EXISTS sessions (
     id_hash TEXT PRIMARY KEY, created_at INTEGER NOT NULL, last_seen_at INTEGER NOT NULL,
     expires_at INTEGER NOT NULL, user_agent TEXT, ip TEXT);
   CREATE TABLE IF NOT EXISTS devices (
     id TEXT PRIMARY KEY, name TEXT NOT NULL, token_hash TEXT NOT NULL UNIQUE, platform TEXT,
     created_at INTEGER NOT NULL, last_seen_at INTEGER, revoked_at INTEGER);
   CREATE TABLE IF NOT EXISTS pairing_codes (
     code_hash TEXT PRIMARY KEY, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, used_at INTEGER);
   CREATE TABLE IF NOT EXISTS recovery_used (code_hash TEXT PRIMARY KEY, used_at INTEGER NOT NULL);
   CREATE TABLE IF NOT EXISTS auth_challenges (id TEXT PRIMARY KEY, challenge TEXT NOT NULL, kind TEXT NOT NULL, expires_at INTEGER NOT NULL);
   CREATE TABLE IF NOT EXISTS rate_limits (key TEXT PRIMARY KEY, count INTEGER NOT NULL, reset_at INTEGER NOT NULL);
   -- settings (key/value JSON), shared
   CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at INTEGER NOT NULL);
   -- worker
   CREATE TABLE IF NOT EXISTS provision_steps (
     step TEXT PRIMARY KEY, status TEXT NOT NULL, detail TEXT, changed INTEGER NOT NULL DEFAULT 0, at INTEGER NOT NULL);
   CREATE TABLE IF NOT EXISTS jobs (
     id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, status TEXT NOT NULL, input TEXT, result TEXT,
     error TEXT, created_at INTEGER NOT NULL, started_at INTEGER, finished_at INTEGER);
   CREATE TABLE IF NOT EXISTS drives (
     id TEXT PRIMARY KEY, dev TEXT, model TEXT, state TEXT NOT NULL, media TEXT, label TEXT,
     arm_job_id INTEGER, progress REAL, updated_at INTEGER NOT NULL);
   CREATE TABLE IF NOT EXISTS disc_history (
     id INTEGER PRIMARY KEY AUTOINCREMENT, drive_id TEXT, kind TEXT, label TEXT, title TEXT, status TEXT NOT NULL,
     arm_job_id INTEGER, output_path TEXT, error TEXT, started_at INTEGER NOT NULL, finished_at INTEGER);
   CREATE TABLE IF NOT EXISTS review_items (
     id INTEGER PRIMARY KEY AUTOINCREMENT, source TEXT NOT NULL, path TEXT NOT NULL UNIQUE, kind TEXT,
     guess TEXT, status TEXT NOT NULL DEFAULT 'pending', created_at INTEGER NOT NULL, resolved_at INTEGER);
   CREATE TABLE IF NOT EXISTS events (
     id INTEGER PRIMARY KEY AUTOINCREMENT, type TEXT NOT NULL, data TEXT NOT NULL, at INTEGER NOT NULL);`,
  // 2: a watch is a child device of the phone that set it up (POST /api/v1/devices/watch); revoking
  // the phone revokes its watch. NULL for every device paired with a code.
  `ALTER TABLE devices ADD COLUMN parent_id TEXT REFERENCES devices(id);
   CREATE INDEX IF NOT EXISTS devices_parent ON devices(parent_id);`,
];

let db: DatabaseSync | null = null;
export function openDb(file = process.env.OBELISK_DB ?? "/appdata/obelisk/obelisk.db"): DatabaseSync {
  if (db) return db;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  db = new DatabaseSync(file);
  db.exec("PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON; PRAGMA synchronous=NORMAL;");
  db.exec("CREATE TABLE IF NOT EXISTS schema_version (v INTEGER NOT NULL)");
  const row = db.prepare("SELECT v FROM schema_version").get() as { v: number } | undefined;
  let v = row?.v ?? 0;
  if (!row) db.prepare("INSERT INTO schema_version (v) VALUES (0)").run();
  while (v < MIGRATIONS.length) {
    db.exec("BEGIN IMMEDIATE");
    try {
      db.exec(MIGRATIONS[v]);
      v++;
      db.prepare("UPDATE schema_version SET v = ?").run(v);
      db.exec("COMMIT");
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
  }
  return db;
}

export function getSetting<T>(key: string, fallback: T): T {
  const r = openDb().prepare("SELECT value FROM settings WHERE key = ?").get(key) as { value: string } | undefined;
  return r ? (JSON.parse(r.value) as T) : fallback;
}
export function setSetting(key: string, value: unknown): void {
  openDb().prepare("INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at")
    .run(key, JSON.stringify(value), Date.now());
}
