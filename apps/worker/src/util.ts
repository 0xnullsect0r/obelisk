import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

export const APPDATA = process.env.OBELISK_APPDATA ?? "/appdata";
export const log = (...a: unknown[]) => console.error(new Date().toISOString(), ...a);
export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
export const env = (k: string, d = ""): string => process.env[k] ?? d;

/** Write a file only if its content differs. Returns true when it changed. */
export function writeIfChanged(file: string, content: string, mode = 0o640): boolean {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  try {
    if (fs.readFileSync(file, "utf8") === content) return false;
  } catch { /* new file */ }
  const tmp = `${file}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, content, { mode });
  fs.renameSync(tmp, file);
  return true;
}
export const readOr = (file: string, d = ""): string => { try { return fs.readFileSync(file, "utf8"); } catch { return d; } };

/** HMAC token for webhook URLs (backends can't send our bearer). */
export const hookToken = (name: string): string =>
  crypto.createHmac("sha256", env("OBELISK_INTERNAL_TOKEN") || (() => { throw new Error("OBELISK_INTERNAL_TOKEN is not set"); })()).update(`hook:${name}`).digest("hex").slice(0, 32);
export const safeEqual = (a: string, b: string): boolean =>
  a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));

export async function retry<T>(fn: () => Promise<T>, what: string, tries = 60, delayMs = 5000): Promise<T> {
  let last: unknown;
  for (let i = 0; i < tries; i++) {
    try { return await fn(); } catch (e) { last = e; await sleep(delayMs); }
  }
  throw new Error(`${what}: gave up (${(last as Error)?.message})`);
}
