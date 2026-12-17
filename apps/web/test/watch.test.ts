import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { claimPairingCode, createPairingCode, createWatchDevice, deviceForToken, listDevices, revokeDevice, WatchSetupError } from "@/lib/devices";
import { createSession, SESSION_COOKIE } from "@/lib/session";
import { one, run } from "@/lib/db";
import { sha256 } from "@/lib/crypto";
import { POST as watchPOST } from "@/app/api/v1/devices/watch/route";
import { POST as pairPOST } from "@/app/api/v1/devices/pair/route";
import { GET as devicesGET } from "@/app/api/v1/devices/route";

const ORIGIN = "https://obelisk.test";
const ctx = { params: Promise.resolve({}) };
const post = (path: string, headers: Record<string, string>) => new NextRequest(`${ORIGIN}${path}`, { method: "POST", headers });
const asDevice = (token: string) => ({ authorization: `Bearer ${token}` });
let ipN = 0;
// Each request from its own address, so the per-address rate limit doesn't couple the tests.
const fresh = (h: Record<string, string>) => ({ ...h, "x-obelisk-peer": `10.9.${++ipN >> 8}.${ipN & 255}` });

function phone(name = "Pixel 9") {
  const p = createPairingCode();
  return claimPairingCode(p.code, name, "android")!;
}

describe("POST /devices/watch", () => {
  it("gives a phone a token for '<phone> watch', stored hashed and linked to the phone", async () => {
    const ph = phone();
    const res = await watchPOST(post("/api/v1/devices/watch", fresh(asDevice(ph.token))), ctx);
    expect(res.status).toBe(201);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const w = (await res.json()) as { token: string; deviceId: string; name: string };
    expect(w.name).toBe("Pixel 9 watch");
    expect(w.token).toMatch(/^obd_/);
    expect(Buffer.from(w.token.slice(4), "base64url").length).toBe(32);
    const row = one<{ token_hash: string; platform: string; parent_id: string }>("SELECT token_hash, platform, parent_id FROM devices WHERE id = ?", w.deviceId)!;
    expect(row.token_hash).toBe(sha256(w.token));
    expect(row.platform).toBe("wear");
    expect(row.parent_id).toBe(ph.deviceId);
    const dev = deviceForToken(w.token)!;
    expect(dev.id).toBe(w.deviceId);
    // The watch token works for the normal API, like a device token.
    const list = await devicesGET(new NextRequest(`${ORIGIN}/api/v1/devices`, { headers: asDevice(w.token) }), ctx);
    expect(list.status).toBe(200);
    const items = ((await list.json()) as { items: { id: string; parentId: string | null; current: boolean }[] }).items;
    expect(items.find((i) => i.id === w.deviceId)).toMatchObject({ parentId: ph.deviceId, current: true });
    expect(items.find((i) => i.id === ph.deviceId)).toMatchObject({ parentId: null, current: false });
  });

  it("keeps one watch per phone: running it again revokes the previous watch", async () => {
    const ph = phone("Tab");
    const a = (await (await watchPOST(post("/x", fresh(asDevice(ph.token))), ctx)).json()) as { token: string; deviceId: string };
    const b = (await (await watchPOST(post("/x", fresh(asDevice(ph.token))), ctx)).json()) as { token: string; deviceId: string };
    expect(deviceForToken(a.token)).toBeNull();
    expect(deviceForToken(b.token)?.id).toBe(b.deviceId);
    expect(listDevices().filter((d) => d.parent_id === ph.deviceId).map((d) => d.id)).toEqual([b.deviceId]);
    // Another phone's watch is untouched.
    const other = phone("Other");
    const c = createWatchDevice(deviceForToken(other.token)!);
    await watchPOST(post("/x", fresh(asDevice(ph.token))), ctx);
    expect(deviceForToken(c.token)?.id).toBe(c.deviceId);
  });

  it("a watch can't mint devices (no grandchildren), nor pairing codes", async () => {
    const ph = phone();
    const w = createWatchDevice(deviceForToken(ph.token)!);
    const res = await watchPOST(post("/x", fresh(asDevice(w.token))), ctx);
    expect(res.status).toBe(403);
    expect(listDevices().some((d) => d.parent_id === w.deviceId)).toBe(false);
    expect(() => createWatchDevice(deviceForToken(w.token)!)).toThrow(WatchSetupError);
    // Its own watch survived the refused attempt.
    expect(deviceForToken(w.token)?.id).toBe(w.deviceId);
    // Device tokens (phone or watch) still can't create pairing codes.
    expect((await pairPOST(post("/api/v1/devices/pair", fresh(asDevice(w.token))), ctx)).status).toBe(403);
    expect((await pairPOST(post("/api/v1/devices/pair", fresh(asDevice(ph.token))), ctx)).status).toBe(403);
  });

  it("refuses the owner's session, a bad token and no credentials", async () => {
    const s = createSession(null, null);
    const before = listDevices().length;
    const owner = await watchPOST(post("/x", fresh({ cookie: `${SESSION_COOKIE}=${s.id}`, origin: ORIGIN })), ctx);
    expect(owner.status).toBe(403);
    expect((await watchPOST(post("/x", fresh(asDevice("obd_nope"))), ctx)).status).toBe(401);
    expect((await watchPOST(post("/x", fresh({})), ctx)).status).toBe(401);
    expect(listDevices().length).toBe(before);
  });

  it("revoking the phone revokes its watch; revoking the watch leaves the phone", async () => {
    const ph = phone();
    const w = createWatchDevice(deviceForToken(ph.token)!);
    expect(revokeDevice(w.deviceId)).toBe(true);
    expect(deviceForToken(w.token)).toBeNull();
    expect(deviceForToken(ph.token)?.id).toBe(ph.deviceId);

    const w2 = createWatchDevice(deviceForToken(ph.token)!);
    expect(revokeDevice(ph.deviceId)).toBe(true);
    expect(deviceForToken(ph.token)).toBeNull();
    expect(deviceForToken(w2.token)).toBeNull();
    expect(one<{ revoked_at: number | null }>("SELECT revoked_at FROM devices WHERE id = ?", w2.deviceId)?.revoked_at).not.toBeNull();
    // A revoked phone can't set up a watch.
    expect((await watchPOST(post("/x", fresh(asDevice(ph.token))), ctx)).status).toBe(401);
  });

  it("a watch whose phone row is revoked is refused even if its own row was missed", () => {
    const ph = phone();
    const w = createWatchDevice(deviceForToken(ph.token)!);
    run("UPDATE devices SET revoked_at = ? WHERE id = ?", Date.now(), ph.deviceId);
    expect(deviceForToken(w.token)).toBeNull();
  });

  it("is rate-limited per address", async () => {
    const ph = phone();
    const h = { ...asDevice(ph.token), "x-obelisk-peer": "10.99.0.1" };
    const codes: number[] = [];
    for (let i = 0; i < 11; i++) codes.push((await watchPOST(post("/x", h), ctx)).status);
    expect(codes.slice(0, 10).every((c) => c === 201)).toBe(true);
    expect(codes[10]).toBe(429);
  });
});
