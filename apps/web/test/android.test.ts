import { describe, expect, it } from "vitest";
import { ANDROID_CERTS_SHA256, androidOrigins, isAppUserAgent } from "@/lib/android";
import { GET } from "@/app/.well-known/assetlinks.json/route";

describe("android app link", () => {
  it("derives Credential Manager origins from the cert fingerprints", () => {
    const o = androidOrigins();
    expect(o).toHaveLength(ANDROID_CERTS_SHA256.length);
    // base64url of the 32 raw bytes, no padding
    for (const x of o) expect(x).toMatch(/^android:apk-key-hash:[A-Za-z0-9_-]{43}$/);
    expect(Buffer.from(o[0].split(":").pop()!, "base64url").toString("hex").toUpperCase()).toBe(ANDROID_CERTS_SHA256[0].replaceAll(":", ""));
  });
  it("recognises the app's WebView by its user agent mark", () => {
    expect(isAppUserAgent("Mozilla/5.0 (Linux; Android 15; wv) Chrome/140 Mobile ObeliskAndroid/0.2.0")).toBe(true);
    expect(isAppUserAgent("Mozilla/5.0 (Linux; Android 15) Chrome/140 Mobile")).toBe(false);
    expect(isAppUserAgent(null)).toBe(false);
  });
  it("publishes get_login_creds for the package", async () => {
    const j = await GET().json();
    expect(j[0].relation).toEqual(["delegate_permission/common.get_login_creds"]);
    expect(j[0].target.package_name).toBe("dev.nullsect0r.obelisk");
  });
});
