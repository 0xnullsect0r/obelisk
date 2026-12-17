import { ANDROID_CERTS_SHA256, ANDROID_PACKAGE } from "@/lib/android";

/** Digital Asset Links: lets the Android app use this site's passkeys (WebView sign-in in Settings). */
export const dynamic = "force-static";
export function GET() {
  return Response.json([
    { relation: ["delegate_permission/common.get_login_creds"], target: { namespace: "android_app", package_name: ANDROID_PACKAGE, sha256_cert_fingerprints: ANDROID_CERTS_SHA256 } },
  ]);
}
