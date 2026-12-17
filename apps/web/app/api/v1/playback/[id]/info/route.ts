import { randomUUID } from "node:crypto";
import { z } from "zod";
import { body, HttpError, json, route } from "@/lib/api";
import { jf, mapStreams, ownerId, ticksToSec, type JfItem, type JfMediaSource } from "@/lib/jellyfin";
import { DEFAULT_MAX_BITRATE, deviceProfile, playMode } from "@/lib/profile";
import { getSetting } from "@obelisk/backends";
import { STREAM_PREFIX, stripSecrets } from "@/lib/hls";

const Body = z.object({
  mediaSourceId: z.string().max(64).optional(),
  audioIndex: z.number().int().min(0).max(999).optional(),
  subtitleIndex: z.number().int().min(-1).max(999).optional(),
  startSec: z.number().min(0).max(1e6).optional(),
  maxBitrate: z.number().int().min(100_000).max(400_000_000).optional(),
  forceTranscode: z.boolean().optional(),
  caps: z.object({ video: z.array(z.string().max(20)).max(10), audio: z.array(z.string().max(20)).max(12), containers: z.array(z.string().max(10)).max(10).optional() }).default({ video: ["h264"], audio: ["aac", "mp3"] }),
});

/** Maps a Jellyfin URL (TranscodingUrl, "/videos/…?…&ApiKey=…") to our stream proxy. */
function toProxy(url: string): string {
  const u = new URL(url, "http://jellyfin.invalid");
  const q = stripSecrets(u.searchParams).toString();
  return STREAM_PREFIX + u.pathname.replace(/^\/+/, "") + (q ? `?${q}` : "");
}

/** PlaybackInfo for an item with the browser's device profile; returns a /api/v1/stream URL. */
export const POST = route<{ id: string }>({ auth: "any" }, async ({ req, params }) => {
  if (!/^[0-9a-f-]{32,36}$/i.test(params.id)) throw new HttpError(400, "bad id");
  const b = await body(req, Body);
  const userId = await ownerId();
  const item = await jf<JfItem>("GET", `/Items/${params.id}`, { query: { userId } });
  const isAudio = item.Type === "Audio";
  // Every stream crosses the home uplink, so the owner's cap (Settings → Quality) bounds what a client may ask for.
  const cap = getSetting<number>("playback.maxBitrate", DEFAULT_MAX_BITRATE);
  const profile = deviceProfile({ ...b.caps, maxBitrate: Math.min(b.maxBitrate ?? cap, cap) });
  const info = await jf<{ MediaSources: JfMediaSource[]; PlaySessionId?: string; ErrorCode?: string }>("POST", `/Items/${params.id}/PlaybackInfo`, {
    query: { userId },
    body: {
      UserId: userId,
      DeviceProfile: profile,
      MaxStreamingBitrate: profile.MaxStreamingBitrate,
      StartTimeTicks: Math.round((b.startSec ?? 0) * 10_000_000),
      AudioStreamIndex: b.audioIndex,
      SubtitleStreamIndex: b.subtitleIndex,
      MediaSourceId: b.mediaSourceId,
      EnableDirectPlay: !b.forceTranscode,
      EnableDirectStream: !b.forceTranscode,
      EnableTranscoding: true,
      AllowVideoStreamCopy: !b.forceTranscode,
      AllowAudioStreamCopy: !b.forceTranscode,
      AutoOpenLiveStream: true,
    },
  });
  if (info.ErrorCode) throw new HttpError(409, `Jellyfin can't play this here (${info.ErrorCode}).`);
  const ms = (b.mediaSourceId && info.MediaSources.find((m) => m.Id === b.mediaSourceId)) || info.MediaSources[0];
  if (!ms) throw new HttpError(404, "no playable media source");
  const playSessionId = info.PlaySessionId ?? randomUUID().replace(/-/g, "");
  let mode = playMode(ms);
  if (b.forceTranscode && ms.TranscodingUrl) mode = "transcode";
  let url: string;
  if (mode === "direct" || !ms.TranscodingUrl) {
    mode = "direct";
    const q = new URLSearchParams({ static: "true", mediaSourceId: ms.Id, PlaySessionId: playSessionId });
    if (ms.ETag) q.set("Tag", ms.ETag);
    url = `${STREAM_PREFIX}${isAudio ? "Audio" : "Videos"}/${params.id}/stream${ms.Container && !ms.Container.includes(",") ? `.${ms.Container}` : ""}?${q}`;
  } else {
    url = toProxy(ms.TranscodingUrl);
  }
  const streams = mapStreams(ms.MediaStreams);
  const subtitles = (ms.MediaStreams ?? [])
    .filter((s) => s.Type === "Subtitle" && s.IsTextSubtitleStream !== false)
    .map((s) => ({
      index: s.Index,
      title: s.DisplayTitle ?? s.Language ?? `Subtitle ${s.Index}`,
      language: s.Language ?? null,
      forced: !!s.IsForced,
      default: !!s.IsDefault,
      url: `/api/v1/subtitles/${params.id}/${ms.Id}/${s.Index}.vtt`,
    }));
  return json({
    itemId: params.id,
    playSessionId,
    mediaSourceId: ms.Id,
    mode,
    url,
    hls: /\.m3u8(\?|$)/.test(url),
    container: ms.Container ?? null,
    durationSec: ticksToSec(ms.RunTimeTicks ?? item.RunTimeTicks) || null,
    startSec: b.startSec ?? ticksToSec(item.UserData?.PlaybackPositionTicks),
    audioIndex: b.audioIndex ?? ms.DefaultAudioStreamIndex ?? null,
    subtitleIndex: b.subtitleIndex ?? ms.DefaultSubtitleStreamIndex ?? -1,
    streams,
    subtitles,
  });
});
