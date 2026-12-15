import { expect, test } from "@playwright/test";

const MOVIE = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1";

test("library browse: films grid → detail", async ({ page }) => {
  await page.goto("/library/movies");
  const tile = page.getByTestId("tile").filter({ hasText: "Big Buck Bunny" });
  await expect(tile).toBeVisible();
  await tile.click();
  await expect(page).toHaveURL(new RegExp(`/item/${MOVIE}`));
  await expect(page.getByRole("heading", { name: "Big Buck Bunny" })).toBeVisible();
  await expect(page.getByTestId("play")).toBeVisible();
});

test("music: album → tracks → music bar", async ({ page }) => {
  await page.goto("/library/albums");
  await page.getByTestId("tile").filter({ hasText: "Public Domain Hits" }).click();
  await expect(page.getByTestId("tracks")).toContainText("Maple Leaf Rag");
  await page.getByTestId("tracks").getByRole("button", { name: /Maple Leaf Rag/ }).click();
  await expect(page.getByTestId("music-bar")).toContainText("Maple Leaf Rag");
});

test("player gets a proxied stream URL with no backend secrets", async ({ page }) => {
  await page.goto(`/watch/${MOVIE}`);
  const video = page.getByTestId("video");
  await expect(video).toHaveAttribute("data-stream-url", /^\/api\/v1\/stream\/videos\/.+\/master\.m3u8\?/);
  const url = (await video.getAttribute("data-stream-url"))!;
  expect(url).not.toMatch(/ApiKey|api_key|jf-owner-token/);
  await expect(page.getByTestId("play-mode")).toHaveText(/Remux|Transcoding|Direct/);
  const master = await page.request.get(url);
  expect(master.status()).toBe(200);
  const body = await master.text();
  expect(body).toContain("/api/v1/stream/videos/");
  expect(body).not.toMatch(/jf-owner-token|127\.0\.0\.1/);
});

test("downloads page renders live SSE data and a VPN-off badge", async ({ page }) => {
  await page.goto("/downloads");
  await expect(page.getByTestId("download-row")).toContainText("Night of the Living Dead (1968) [SSE]");
  await expect(page.getByTestId("vpn-badge")).toHaveText("VPN off");
});

test("devices: a pairing code is shown with its QR", async ({ page }) => {
  await page.goto("/settings/devices");
  await page.getByRole("button", { name: "Pair a device" }).click();
  await expect(page.getByTestId("pair-code")).toHaveText(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
  await expect(page.getByTestId("pairing").locator("svg")).toBeVisible();
});
