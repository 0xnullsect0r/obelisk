import { test } from "node:test";
import assert from "node:assert/strict";
import { parseName } from "./imports.ts";

test("parseName", () => {
  assert.deepEqual(parseName("Night of the Living Dead (1968)"), { title: "Night of the Living Dead", year: 1968 });
  assert.deepEqual(parseName("Night.of.the.Living.Dead.1968.1080p.mkv"), { title: "Night of the Living Dead", year: 1968 });
  assert.deepEqual(parseName("The Show S01E02.mkv"), { title: "The Show", year: undefined });
  assert.deepEqual(parseName("Plain Title"), { title: "Plain Title", year: undefined });
});
