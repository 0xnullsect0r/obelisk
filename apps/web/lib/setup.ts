import "server-only";
import { setupToken, SETUP_TTL_SEC, recoveryHashes } from "./config";
import { nowSec, safeEqual, sha256 } from "./crypto";
import { passkeyCount } from "./webauthn";
import { run } from "./db";

/** Is first-run setup still open (no passkey yet, token not expired)? */
export function setupOpen(): boolean {
  return passkeyCount() === 0 && nowSec() - setupToken().issued <= SETUP_TTL_SEC;
}

/** Constant-time check of a presented setup token; only while setup is open. */
export function checkSetupToken(presented: string): boolean {
  if (!setupOpen()) return false;
  return safeEqual(presented, setupToken().token);
}

export function normalizeRecovery(code: string): string {
  const c = code.trim().toLowerCase().replace(/\s+/g, "");
  return /^[a-z0-9]{15}$/.test(c) ? `${c.slice(0, 5)}-${c.slice(5, 10)}-${c.slice(10)}` : c;
}

/** Spends a recovery code: sha256 must be in OBELISK_RECOVERY_HASHES and not yet used. */
export function useRecoveryCode(code: string): boolean {
  const h = sha256(normalizeRecovery(code));
  if (!recoveryHashes().some((x) => safeEqual(x, h))) return false;
  try {
    run("INSERT INTO recovery_used (code_hash, used_at) VALUES (?, ?)", h, Date.now());
    return true;
  } catch {
    return false; // already used (primary key)
  }
}
