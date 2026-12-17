/**
 * The Obelisk Android app (phone + watch, one applicationId). Its Settings screen shows these web
 * settings pages in a WebView, where the owner signs in with the same passkey. Two certificates:
 * Google Play's app-signing key (Play builds) and the upload key (sideloaded/GitHub builds).
 * Public values; they go into /.well-known/assetlinks.json and the WebAuthn origin allow-list.
 */
export const ANDROID_PACKAGE = "dev.nullsect0r.obelisk";
export const ANDROID_CERTS_SHA256 = [
  "B6:41:21:5E:C5:C4:5D:8D:F9:38:D4:3C:05:15:CD:87:74:D4:1A:FB:8A:53:F9:81:CF:BC:64:2C:42:8A:9A:95", // Play app signing
  "EB:60:53:55:74:15:65:3D:4D:5D:E8:8E:FD:80:F6:A8:A7:E9:E4:1C:78:0A:16:6F:AC:CA:97:C2:F6:1B:74:1F", // upload key
];

/** Credential Manager's origin for a passkey ceremony run by the app: android:apk-key-hash:<base64url sha256>. */
export const androidOrigins = () =>
  ANDROID_CERTS_SHA256.map((f) => `android:apk-key-hash:${Buffer.from(f.replaceAll(":", ""), "hex").toString("base64url")}`);

/** The app's WebView adds this to its user agent; those pages drop the site's own header (the app has its own). */
export const APP_UA_MARK = "ObeliskAndroid/";
export const isAppUserAgent = (ua: string | null | undefined) => !!ua && ua.includes(APP_UA_MARK);
