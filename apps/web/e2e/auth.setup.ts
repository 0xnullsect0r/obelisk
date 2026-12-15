import { expect, test } from "@playwright/test";
import { SETUP_TOKEN } from "../playwright.config";

test("setup registers a passkey, then sign-in works with it", async ({ page, context }) => {
  const cdp = await context.newCDPSession(page);
  await cdp.send("WebAuthn.enable");
  await cdp.send("WebAuthn.addVirtualAuthenticator", {
    options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true },
  });

  // A wrong token is refused.
  await page.goto("/setup?token=wrong");
  await page.getByTestId("setup-submit").click();
  await expect(page.locator(".form-summary")).toContainText(/token/i);

  await page.goto(`/setup?token=${SETUP_TOKEN}`);
  await page.getByLabel("Name this passkey").fill("E2E key");
  await page.getByTestId("setup-submit").click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole("heading", { name: "Home" })).toBeVisible();

  // Setup is closed now.
  const again = await page.request.post("/api/v1/auth/setup/options", { data: { token: SETUP_TOKEN }, headers: { origin: "http://localhost:3100" } });
  expect(again.status()).toBe(403);

  // Sign out, then in with the same passkey.
  const out = await page.request.post("/api/v1/auth/logout", { headers: { origin: "http://localhost:3100" } });
  expect(out.status()).toBe(200);
  await page.goto("/");
  await expect(page).toHaveURL(/\/login/);
  await page.getByTestId("passkey-login").click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole("heading", { name: "Home" })).toBeVisible();
  await context.storageState({ path: ".e2e/owner.json" });
});
