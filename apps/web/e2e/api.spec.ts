import { expect, test } from "@playwright/test";

test("health is public and carries no secrets", async ({ request }) => {
  const r = await request.get("/api/v1/health");
  expect(r.status()).toBe(200);
  expect(Object.keys(await r.json()).sort()).toEqual(["ok", "version"]);
});

test("unauthenticated /api/v1/* gets 401", async ({ request }) => {
  for (const p of ["/api/v1/library/home", "/api/v1/library/items?type=movies", "/api/v1/downloads", "/api/v1/devices", "/api/v1/events", "/api/v1/stream/videos/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1/master.m3u8", "/api/v1/settings/sources"]) {
    expect((await request.get(p)).status(), p).toBe(401);
  }
  expect((await request.post("/api/v1/devices/pair", { headers: { origin: "http://localhost:3100" } })).status()).toBe(401);
  expect((await request.get("/api/v1/library/home", { headers: { authorization: "Bearer obd_nope" } })).status()).toBe(401);
});

test("cross-site writes are refused", async ({ request }) => {
  expect((await request.post("/api/v1/auth/login/options", { headers: { origin: "https://evil.example" } })).status()).toBe(403);
});

test("pages redirect to sign-in", async ({ page }) => {
  await page.goto("/library");
  await expect(page).toHaveURL(/\/(login|setup)/);
});
