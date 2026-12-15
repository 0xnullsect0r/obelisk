import { test } from "node:test";
import assert from "node:assert/strict";
import { patchIni, qbitPasswordHash, qbitHashMatches } from "./preseed.ts";

test("patchIni replaces, appends and adds sections without touching other keys", () => {
  const src = "[Preferences]\nWebUI\\Port=9090\nOther=1\n\n[BitTorrent]\nSession\\Port=1\n";
  const out = patchIni(src, { Preferences: { "WebUI\\Port": "8080", "WebUI\\New": "x" }, LegalNotice: { Accepted: "true" } });
  assert.match(out, /WebUI\\Port=8080/);
  assert.match(out, /Other=1/);
  assert.match(out, /\[Preferences\][^[]*WebUI\\New=x/);
  assert.match(out, /\[LegalNotice\]\nAccepted=true/);
  assert.equal(patchIni(out, { Preferences: { "WebUI\\Port": "8080" } }), out, "idempotent");
});

test("qBittorrent PBKDF2 hash round-trips", () => {
  const h = qbitPasswordHash("s3cret");
  assert.match(h, /^"@ByteArray\([A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+\)"$/);
  assert.ok(qbitHashMatches(h, "s3cret"));
  assert.ok(!qbitHashMatches(h, "nope"));
});
