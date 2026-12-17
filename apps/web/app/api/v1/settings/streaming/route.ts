import { z } from "zod";
import { getSetting, setSetting } from "@obelisk/backends";
import { body, json, route } from "@/lib/api";
import { DEFAULT_MAX_BITRATE } from "@/lib/profile";

/** Streaming cap: every stream crosses the home uplink (the gateway sits behind it), so one cap applies to all. */
export const GET = route({ auth: "any" }, async () => json({ maxBitrate: getSetting<number>("playback.maxBitrate", DEFAULT_MAX_BITRATE), default: DEFAULT_MAX_BITRATE }));

export const PUT = route({ auth: "owner" }, async ({ req }) => {
  const b = await body(req, z.object({ maxBitrate: z.number().int().min(1_000_000).max(200_000_000) }));
  setSetting("playback.maxBitrate", b.maxBitrate);
  return json({ ok: true });
});
