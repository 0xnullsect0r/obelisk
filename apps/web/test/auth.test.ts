import { createHash } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { createSession, readSession, revokeSession, SESSION_COOKIE, SESSION_TTL_MS, listSessions } from "@/lib/session";
import { claimPairingCode, createPairingCode, deviceForToken, revokeDevice, PAIRING_TTL_MS } from "@/lib/devices";
import { principalFrom } from "@/lib/auth";
import { checkSetupToken, setupOpen, useRecoveryCode } from "@/lib/setup";
import { allow } from "@/lib/ratelimit";
import { json, route } from "@/lib/api";
import { run } from "@/lib/db";
import { takeChallenge } from "@/lib/webauthn";
import { sha256 } from "@/lib/crypto";

const ORIGIN = "https://obelisk.test";
const req = (path: string, init: { method?: string; headers?: Record<string, string> } = {}) => new NextRequest(`${ORIGIN}${path}`, { method: init.method ?? "GET", headers: init.headers });
const ctx = { params: Promise.resolve({}) };

describe("sessions", () => {
  it("stores only the hash and reads back the session", () => {
    const s = createSession("UA", "1.2.3.4");
    const rows = listSessions();
    expect(rows.some((r) => r.id_hash === sha256(s.id))).toBe(true);
    expect(rows.some((r) => r.id_hash === s.id)).toBe(false);
    expect(readSession(s.id)?.session.ip).toBe("1.2.3.4");
    expect(readSession("nope")).toBeNull();
    expect(readSession(undefined)).toBeNull();
  });
  it("slides after an hour and expires after 30 days", () => {
    const s = createSession(null, null);
    const t0 = Date.now();
    vi.useFakeTimers({ now: t0 + 2 * 3600_000 });
    const r = readSession(s.id);
    expect(r?.slid).toBe(true);
    expect(r?.session.expires_at).toBe(t0 + 2 * 3600_000 + SESSION_TTL_MS);
    vi.setSystemTime(t0 + 2 * 3600_000 + SESSION_TTL_MS + 1);
    expect(readSession(s.id)).toBeNull();
    vi.useRealTimers();
  });
  it("revokes", () => {
    const s = createSession(null, null);
    expect(revokeSession(sha256(s.id))).toBe(true);
    expect(readSession(s.id)).toBeNull();
  });
});

describe("pairing + device tokens", () => {
  it("issues a 256-bit token once per code and stores only its hash", () => {
    const p = createPairingCode();
    expect(p.code).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    expect(p.url).toBe(`obelisk://pair?url=${encodeURIComponent(ORIGIN)}&code=${encodeURIComponent(p.code)}`);
    const c = claimPairingCode(p.code.toLowerCase().replace("-", " "), "Pixel", "android");
    expect(c).not.toBeNull();
    expect(Buffer.from(c!.token.slice(4), "base64url").length).toBe(32);
    expect(claimPairingCode(p.code, "Again", "android")).toBeNull();
    expect(deviceForToken(c!.token)?.name).toBe("Pixel");
    expect(deviceForToken(c!.token.slice(0, -1) + "x")).toBeNull();
    expect(revokeDevice(c!.deviceId)).toBe(true);
    expect(deviceForToken(c!.token)).toBeNull();
  });
  it("refuses expired and unknown codes", () => {
    const p = createPairingCode();
    vi.useFakeTimers({ now: Date.now() + PAIRING_TTL_MS + 1000 });
    expect(claimPairingCode(p.code, "Late", "android")).toBeNull();
    vi.useRealTimers();
    expect(claimPairingCode("AAAA-AAAA", "x", "android")).toBeNull();
  });
});

describe("principalFrom", () => {
  it("bearer wins over cookie, and a bad bearer is nobody", () => {
    const s = createSession(null, null);
    const p = createPairingCode();
    const d = claimPairingCode(p.code, "Tab", "android")!;
    expect(principalFrom(new Headers({ cookie: `${SESSION_COOKIE}=${s.id}` }))?.kind).toBe("owner");
    expect(principalFrom(new Headers({ cookie: `${SESSION_COOKIE}=${s.id}`, authorization: `Bearer ${d.token}` }))?.kind).toBe("device");
    expect(principalFrom(new Headers({ cookie: `${SESSION_COOKIE}=${s.id}`, authorization: "Bearer wrong" }))).toBeNull();
  });
});

describe("setup token + recovery codes", () => {
  beforeEach(() => run("DELETE FROM passkeys"));
  it("accepts only the right token while no passkey exists and within 30 minutes", async () => {
    const { setupToken } = await import("@/lib/config");
    const tok = setupToken().token;
    expect(setupOpen()).toBe(true);
    expect(checkSetupToken(tok)).toBe(true);
    expect(checkSetupToken(tok + "x")).toBe(false);
    expect(checkSetupToken("")).toBe(false);
    vi.useFakeTimers({ now: (setupToken().issued + 31 * 60) * 1000 });
    expect(checkSetupToken(tok)).toBe(false);
    vi.useRealTimers();
    run("INSERT INTO passkeys (id, public_key, name, created_at) VALUES ('k', x'00', 'k', 0)");
    expect(checkSetupToken(tok)).toBe(false);
  });
  it("recovery codes work once", () => {
    const code = "abcde-fghij-klmno";
    process.env.OBELISK_RECOVERY_HASHES = `${"0".repeat(64)},${createHash("sha256").update(code).digest("hex")}`;
    expect(useRecoveryCode("ABCDE FGHIJ KLMNO".replace(/ /g, ""))).toBe(true);
    expect(useRecoveryCode(code)).toBe(false);
    expect(useRecoveryCode("zzzzz-zzzzz-zzzzz")).toBe(false);
  });
});

describe("challenges", () => {
  it("are single use and kind-bound", () => {
    run("INSERT INTO auth_challenges (id, challenge, kind, expires_at) VALUES ('c1', 'x', 'login', ?)", Date.now() + 60000);
    expect(takeChallenge("c1", "setup")).toBeNull();
    run("INSERT INTO auth_challenges (id, challenge, kind, expires_at) VALUES ('c2', 'y', 'login', ?)", Date.now() + 60000);
    expect(takeChallenge("c2", "login")).toBe("y");
    expect(takeChallenge("c2", "login")).toBeNull();
  });
});

describe("rate limits", () => {
  it("counts in a window", () => {
    for (let i = 0; i < 3; i++) expect(allow("t:1", 3, 60)).toBe(true);
    expect(allow("t:1", 3, 60)).toBe(false);
    expect(allow("t:2", 3, 60)).toBe(true);
  });
});

describe("route wrapper", () => {
  const ownerOnly = route({ auth: "owner" }, () => json({ ok: true }));
  const anyAuth = route({ auth: "any" }, () => json({ ok: true }));
  it("401 without credentials, 403 for device tokens on owner routes", async () => {
    expect((await anyAuth(req("/api/v1/x"), ctx)).status).toBe(401);
    const p = createPairingCode();
    const d = claimPairingCode(p.code, "Tab", "android")!;
    const bearer = { authorization: `Bearer ${d.token}` };
    expect((await anyAuth(req("/api/v1/x", { headers: bearer }), ctx)).status).toBe(200);
    expect((await ownerOnly(req("/api/v1/x", { method: "POST", headers: bearer }), ctx)).status).toBe(403);
  });
  it("checks Origin on cookie-authenticated writes", async () => {
    const s = createSession(null, null);
    const cookie = `${SESSION_COOKIE}=${s.id}`;
    expect((await ownerOnly(req("/api/v1/x", { method: "POST", headers: { cookie, origin: ORIGIN } }), ctx)).status).toBe(200);
    expect((await ownerOnly(req("/api/v1/x", { method: "POST", headers: { cookie, origin: "https://evil.example" } }), ctx)).status).toBe(403);
    expect((await ownerOnly(req("/api/v1/x", { method: "POST", headers: { cookie } }), ctx)).status).toBe(403);
    expect((await ownerOnly(req("/api/v1/x", { headers: { cookie } }), ctx)).status).toBe(200);
  });
  it("rate-limits", async () => {
    const limited = route({ auth: "public", limit: ["rl-test", 2, 60] }, () => json({ ok: true }));
    const r = () => limited(req("/api/v1/x"), ctx);
    expect((await r()).status).toBe(200);
    expect((await r()).status).toBe(200);
    expect((await r()).status).toBe(429);
  });
});
