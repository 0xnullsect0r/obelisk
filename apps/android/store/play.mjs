// Google Play Developer API helper for Obelisk releases (service-account JSON in env PLAY_SA_JSON, from Pass).
//   node apps/android/store/play.mjs upload <app-release.aab> <internal|alpha> "<release notes>"   (RELEASE_STATUS=completed to roll out)
//   node apps/android/store/play.mjs tracks
//   node apps/android/store/play.mjs track <track> <versionCode> <draft|completed> <name> "<notes>"
import crypto from "node:crypto"; import fs from "node:fs";
const sa = JSON.parse(process.env.PLAY_SA_JSON);
const PKG = "dev.nullsect0r.obelisk";
const b64 = (o) => Buffer.from(typeof o === "string" ? o : JSON.stringify(o)).toString("base64url");
const now = Math.floor(Date.now() / 1000);
const head = b64({ alg: "RS256", typ: "JWT" }), body = b64({ iss: sa.client_email, scope: "https://www.googleapis.com/auth/androidpublisher", aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 3600 });
const sig = crypto.sign("RSA-SHA256", Buffer.from(`${head}.${body}`), sa.private_key).toString("base64url");
const T = (await (await fetch("https://oauth2.googleapis.com/token", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: `${head}.${body}.${sig}` }) })).json()).access_token;
const API = `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${PKG}`;
async function j(method, url, body, ct = "application/json") {
  const r = await fetch(url, { method, headers: { authorization: `Bearer ${T}`, ...(body ? { "content-type": ct } : {}) }, body: body && ct === "application/json" ? JSON.stringify(body) : body });
  const t = await r.text(); if (!r.ok) throw new Error(`${method} ${url.replace(API, "")} ${r.status} ${t.slice(0, 600)}`); return t ? JSON.parse(t) : {};
}
const [cmd, ...a] = process.argv.slice(2);
const edit = await j("POST", `${API}/edits`);
const E = `${API}/edits/${edit.id}`, U = `https://androidpublisher.googleapis.com/upload/androidpublisher/v3/applications/${PKG}/edits/${edit.id}`;
if (cmd === "tracks") console.log(JSON.stringify(await j("GET", `${E}/tracks`), null, 1));
else if (cmd === "track") {   // track <name> <versionCode> <status> <releaseName> <notes>
  const [track, vc, status, name, notes] = a;
  await j("PUT", `${E}/tracks/${track}`, { track, releases: [{ name, versionCodes: [vc], status, releaseNotes: [{ language: "en-US", text: notes }] }] });
} else if (cmd === "upload") {
  const [aab, track, notes] = a;
  const b = await j("POST", `${U}/bundles?uploadType=media`, fs.readFileSync(aab), "application/octet-stream");
  console.log("bundle versionCode", b.versionCode);
  await j("PUT", `${E}/tracks/${track}`, { track, releases: [{ name: process.env.RELEASE_NAME ?? `${b.versionCode}`, versionCodes: [String(b.versionCode)], status: process.env.RELEASE_STATUS ?? "draft", releaseNotes: [{ language: "en-US", text: notes }] }] });
}
const c = await j("POST", `${E}:commit${process.env.CHANGES_NOT_SENT ? "?changesNotSentForReview=true" : ""}`).catch((e) => ({ error: e.message }));
console.log("commit", JSON.stringify(c).slice(0, 500));
