import { randomToken, nowSec } from "./crypto";

/**
 * Obelisk's own settings, from the environment (docs/architecture.md, "Environment"). Server-side only.
 * Read lazily, so tests can set process.env first.
 */
const str = (k: string): string => (process.env[k] ?? "").trim();

export function publicUrl(): URL {
  return new URL(str("OBELISK_PUBLIC_URL") || "http://localhost:3000");
}
export const publicOrigin = (): string => publicUrl().origin;
export const rpId = (): string => str("OBELISK_RP_ID") || publicUrl().hostname;

/** The comma list of addresses or CIDRs allowed to set X-Forwarded-*. */
export const trustedProxies = (): string[] =>
  str("OBELISK_TRUSTED_PROXIES").split(",").map((s) => s.trim()).filter(Boolean);

/** sha256 hex hashes of the lower-case recovery codes. */
export const recoveryHashes = (): string[] =>
  str("OBELISK_RECOVERY_HASHES").split(",").map((s) => s.trim().toLowerCase()).filter((s) => /^[0-9a-f]{64}$/.test(s));

export const SETUP_TTL_SEC = 30 * 60;

declare global {
  var __obeliskSetup: { token: string; issued: number; generated: boolean } | undefined;
}

/**
 * The first-run setup token and when it was issued. From OBELISK_SETUP_TOKEN(+_ISSUED); when the
 * env token is empty, one is generated once per process (and logged by instrumentation.ts).
 */
export function setupToken(): { token: string; issued: number; generated: boolean } {
  if (globalThis.__obeliskSetup) return globalThis.__obeliskSetup;
  const env = str("OBELISK_SETUP_TOKEN");
  const issuedEnv = Number(str("OBELISK_SETUP_TOKEN_ISSUED"));
  const s = env
    ? { token: env, issued: Number.isFinite(issuedEnv) && issuedEnv > 0 ? issuedEnv : nowSec(), generated: false }
    : { token: randomToken(24), issued: nowSec(), generated: true };
  return (globalThis.__obeliskSetup = s);
}

export const version = (): string => process.env.OBELISK_VERSION ?? "0.1.0";
