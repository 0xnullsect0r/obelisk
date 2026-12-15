import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

export const sha256 = (s: string | Buffer): string => createHash("sha256").update(s).digest("hex");

/** A random url-safe token of `bytes` bytes (256 bits by default). */
export const randomToken = (bytes = 32): string => randomBytes(bytes).toString("base64url");

/** Constant-time string compare (hashes both sides first so length differences leak nothing). */
export function safeEqual(a: string, b: string): boolean {
  const x = createHash("sha256").update(a).digest();
  const y = createHash("sha256").update(b).digest();
  return timingSafeEqual(x, y) && a.length === b.length;
}

export const nowSec = (): number => Math.floor(Date.now() / 1000);
