import "server-only";
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type RegistrationResponseJSON,
} from "@simplewebauthn/server";
import { all, one, run } from "./db";
import { randomToken } from "./crypto";
import { publicOrigin, rpId } from "./config";
import { androidOrigins } from "./android";

/**
 * Passkeys for the one owner (@simplewebauthn/server, as in Lapboard). Discoverable credentials,
 * user verification required, attestation none. RP ID = OBELISK_RP_ID, origin = OBELISK_PUBLIC_URL.
 * Challenges live in auth_challenges (5 min, single use) and are referenced by an opaque id.
 */
const CHALLENGE_TTL_MS = 5 * 60 * 1000;
const OWNER_HANDLE = new TextEncoder().encode("obelisk-owner");
export type ChallengeKind = "setup" | "register" | "login";

export interface PasskeyRow {
  id: string;
  name: string;
  created_at: number;
  last_used_at: number | null;
}
export const passkeyCount = () => one<{ n: number }>("SELECT COUNT(*) AS n FROM passkeys")?.n ?? 0;
export const listPasskeys = () => all<PasskeyRow>("SELECT id, name, created_at, last_used_at FROM passkeys ORDER BY created_at");
export const renamePasskey = (id: string, name: string) => Number(run("UPDATE passkeys SET name = ? WHERE id = ?", name.trim().slice(0, 60) || "Passkey", id).changes) === 1;
export const deletePasskey = (id: string) => Number(run("DELETE FROM passkeys WHERE id = ?", id).changes) === 1;

function saveChallenge(challenge: string, kind: ChallengeKind): string {
  const id = randomToken(18);
  const t = Date.now();
  run("DELETE FROM auth_challenges WHERE expires_at <= ?", t);
  run("INSERT INTO auth_challenges (id, challenge, kind, expires_at) VALUES (?, ?, ?, ?)", id, challenge, kind, t + CHALLENGE_TTL_MS);
  return id;
}

/** Takes (and deletes) a challenge: once only, for its kind, before it expires. */
export function takeChallenge(id: string, kind: ChallengeKind): string | null {
  const row = one<{ challenge: string; kind: string; expires_at: number }>("SELECT challenge, kind, expires_at FROM auth_challenges WHERE id = ?", id);
  if (!row) return null;
  if (Number(run("DELETE FROM auth_challenges WHERE id = ?", id).changes) !== 1) return null;
  if (row.kind !== kind || row.expires_at <= Date.now()) return null;
  return row.challenge;
}

export async function registrationOptions(kind: "setup" | "register") {
  const existing = all<{ id: string; transports: string | null }>("SELECT id, transports FROM passkeys");
  const options = await generateRegistrationOptions({
    rpName: "Obelisk",
    rpID: rpId(),
    userName: "owner",
    userDisplayName: "Obelisk owner",
    userID: OWNER_HANDLE,
    attestationType: "none",
    excludeCredentials: existing.map((p) => ({ id: p.id, transports: p.transports ? p.transports.split(",") : undefined })),
    authenticatorSelection: { residentKey: "required", userVerification: "required" },
    supportedAlgorithmIDs: [-8, -7, -257],
  });
  return { options, challengeId: saveChallenge(options.challenge, kind) };
}

export async function finishRegistration(challenge: string, response: RegistrationResponseJSON, name: string): Promise<{ id: string } | { error: string }> {
  let v;
  try {
    v = await verifyRegistrationResponse({ response, expectedChallenge: challenge, expectedOrigin: publicOrigin(), expectedRPID: rpId(), requireUserVerification: true });
  } catch {
    return { error: "The passkey couldn't be checked. Try again." };
  }
  if (!v.verified) return { error: "The passkey couldn't be checked. Try again." };
  const c = v.registrationInfo.credential;
  if (one("SELECT 1 AS x FROM passkeys WHERE id = ?", c.id)) return { error: "That passkey is already registered." };
  run("INSERT INTO passkeys (id, public_key, counter, transports, name, created_at) VALUES (?, ?, ?, ?, ?, ?)",
    c.id, Buffer.from(c.publicKey), c.counter, (c.transports ?? []).join(","), (name.trim() || "Passkey").slice(0, 60), Date.now());
  return { id: c.id };
}

export async function loginOptions() {
  const options = await generateAuthenticationOptions({ rpID: rpId(), userVerification: "required" });
  return { options, challengeId: saveChallenge(options.challenge, "login") };
}

/** Verifies an assertion against a stored passkey; a counter that has counted must keep rising. */
export async function finishLogin(challenge: string, response: AuthenticationResponseJSON): Promise<boolean> {
  if (!response || typeof response.id !== "string") return false;
  const row = one<{ id: string; public_key: Uint8Array; counter: number; transports: string | null }>("SELECT id, public_key, counter, transports FROM passkeys WHERE id = ?", response.id);
  if (!row) return false;
  try {
    const v = await verifyAuthenticationResponse({
      response,
      expectedChallenge: challenge,
      // The Android app's WebView may run the ceremony through Credential Manager under the app's origin.
      expectedOrigin: [publicOrigin(), ...androidOrigins()],
      expectedRPID: rpId(),
      requireUserVerification: true,
      credential: { id: row.id, publicKey: new Uint8Array(row.public_key), counter: row.counter, transports: row.transports ? (row.transports.split(",") as never) : undefined },
    });
    if (!v.verified) return false;
    const n = v.authenticationInfo.newCounter;
    if (row.counter > 0 && n <= row.counter) return false;
    return Number(run("UPDATE passkeys SET counter = ?, last_used_at = ? WHERE id = ? AND counter = ?", n, Date.now(), row.id, row.counter).changes) === 1;
  } catch {
    return false;
  }
}
