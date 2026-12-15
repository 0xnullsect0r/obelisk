import { z } from "zod";
import { body, route } from "@/lib/api";
import { jf } from "@/lib/jellyfin";

const Body = z.object({
  event: z.enum(["start", "progress", "stopped"]),
  itemId: z.string().regex(/^[0-9a-f-]{32,36}$/i),
  mediaSourceId: z.string().max(64).optional(),
  playSessionId: z.string().max(64).optional(),
  positionSec: z.number().min(0).max(1e7),
  paused: z.boolean().optional(),
  audioIndex: z.number().int().optional(),
  subtitleIndex: z.number().int().optional(),
  mode: z.enum(["direct", "remux", "transcode"]).optional(),
});
const PATH = { start: "/Sessions/Playing", progress: "/Sessions/Playing/Progress", stopped: "/Sessions/Playing/Stopped" } as const;
const METHOD = { direct: "DirectPlay", remux: "DirectStream", transcode: "Transcode" } as const;

/** Resume position + now-playing, reported to Jellyfin's /Sessions/Playing* as the owner. */
export const POST = route({ auth: "any" }, async ({ req }) => {
  const b = await body(req, Body);
  await jf("POST", PATH[b.event], {
    body: {
      ItemId: b.itemId,
      MediaSourceId: b.mediaSourceId,
      PlaySessionId: b.playSessionId,
      PositionTicks: Math.round(b.positionSec * 10_000_000),
      IsPaused: !!b.paused,
      AudioStreamIndex: b.audioIndex,
      SubtitleStreamIndex: b.subtitleIndex,
      PlayMethod: METHOD[b.mode ?? "direct"],
      CanSeek: true,
    },
  });
  return new Response(null, { status: 204 });
});
export const dynamic = "force-dynamic";

