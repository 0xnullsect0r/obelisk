import { test } from "node:test";
import assert from "node:assert/strict";
import { parseImage, newestTag } from "./updates.ts";

test("parseImage handles Docker Hub, library, lscr and ghcr", () => {
  assert.deepEqual(parseImage("jellyfin/jellyfin:10.11.11"), { registry: "registry-1.docker.io", repo: "jellyfin/jellyfin", tag: "10.11.11" });
  assert.deepEqual(parseImage("node:24"), { registry: "registry-1.docker.io", repo: "library/node", tag: "24" });
  assert.deepEqual(parseImage("lscr.io/linuxserver/sonarr:4.0.20.3014-ls9"), { registry: "ghcr.io", repo: "linuxserver/sonarr", tag: "4.0.20.3014-ls9" });
  assert.equal(parseImage("ghcr.io/x/y")?.tag ?? null, null);
});

test("newestTag only compares tags of the same shape", () => {
  const tags = ["4.0.20.3014-ls9", "4.0.21.3100-ls12", "4.0.21.3100", "latest", "develop-5.0.0.1-ls1", "4.0.20.3014-ls10"];
  assert.equal(newestTag("4.0.20.3014-ls9", tags), "4.0.21.3100-ls12");
  assert.equal(newestTag("4.0.20.3014-ls9", ["4.0.20.3014-ls329", "4.0.20.3014-ls9"]), null, "ls counter alone is not an update");
  assert.equal(newestTag("v3.41.3", ["v3.41.3", "v3.42.0", "v4.0.0-rc1", "latest"]), "v3.42.0");
  assert.equal(newestTag("10.11.11", ["10.11.11", "10.11.9"]), null);
  assert.equal(newestTag("latest", ["1.0"]), null);
});
