/**
 * The Jellyfin DeviceProfile for a browser, built from what the browser says it can decode
 * (MediaSource/canPlayType checks in the player). Preference order: direct play → remux (stream copy
 * into HLS) → transcode to H.264/AAC HLS. MKV/AVI are never direct-played in a browser. Pure.
 */
/** Home uplink measured 2026-12-16 at ~15–22 Mbit/s; 12 Mbit/s leaves room for everything else. */
export const DEFAULT_MAX_BITRATE = 12_000_000;

export interface Caps {
  video: string[]; // h264 hevc vp9 av1
  audio: string[]; // aac mp3 opus flac vorbis ac3 eac3 alac
  containers?: string[]; // mp4 webm
  maxBitrate?: number;
}

const ok = (list: string[], allowed: string[]) => list.filter((c) => allowed.includes(c));

export function deviceProfile(caps: Caps) {
  const video = ok(caps.video.map((c) => c.toLowerCase()), ["h264", "hevc", "vp9", "av1"]);
  const audio = ok(caps.audio.map((c) => c.toLowerCase()), ["aac", "mp3", "opus", "flac", "vorbis", "ac3", "eac3", "alac"]);
  if (!video.includes("h264")) video.unshift("h264");
  if (!audio.includes("aac")) audio.unshift("aac");
  const mp4Video = ok(video, ["h264", "hevc", "av1"]);
  const webmVideo = ok(video, ["vp9", "av1"]);
  const maxBitrate = Math.min(Math.max(caps.maxBitrate ?? 40_000_000, 500_000), 200_000_000);
  const audioOnly = ok(audio, ["mp3", "aac", "flac", "opus", "vorbis", "alac"]);
  return {
    Name: "Obelisk Web",
    MaxStreamingBitrate: maxBitrate,
    MaxStaticBitrate: maxBitrate,
    MusicStreamingTranscodingBitrate: 320_000,
    DirectPlayProfiles: [
      { Container: "mp4,m4v", Type: "Video", VideoCodec: mp4Video.join(","), AudioCodec: ok(audio, ["aac", "mp3", "opus", "flac", "ac3", "eac3"]).join(",") },
      ...(webmVideo.length ? [{ Container: "webm", Type: "Video", VideoCodec: webmVideo.join(","), AudioCodec: ok(audio, ["opus", "vorbis"]).join(",") }] : []),
      { Container: "mp3", Type: "Audio", AudioCodec: "mp3" },
      { Container: "m4a,mp4", Type: "Audio", AudioCodec: ok(audio, ["aac", "alac", "flac"]).join(",") },
      ...(audioOnly.includes("flac") ? [{ Container: "flac", Type: "Audio" }] : []),
      ...(audioOnly.includes("opus") ? [{ Container: "ogg,webm", Type: "Audio", AudioCodec: ok(audio, ["opus", "vorbis"]).join(",") }] : []),
    ],
    TranscodingProfiles: [
      // HLS remux/transcode for video: copies streams the browser can decode, else H.264/AAC.
      { Container: "ts", Type: "Video", VideoCodec: ok(video, ["h264", "hevc"]).join(","), AudioCodec: ok(audio, ["aac", "mp3", "ac3", "eac3"]).join(","), Protocol: "hls", Context: "Streaming", MaxAudioChannels: "6", MinSegments: 1, BreakOnNonKeyFrames: true },
      { Container: "mp3", Type: "Audio", AudioCodec: "mp3", Protocol: "http", Context: "Streaming", MaxAudioChannels: "2" },
      { Container: "mp4", Type: "Video", VideoCodec: "h264", AudioCodec: "aac", Protocol: "http", Context: "Static" },
    ],
    ContainerProfiles: [],
    CodecProfiles: [
      { Type: "Video", Codec: "h264", Conditions: [{ Condition: "LessThanEqual", Property: "VideoLevel", Value: "52", IsRequired: false }] },
    ],
    SubtitleProfiles: [
      { Format: "vtt", Method: "External" },
      { Format: "srt", Method: "External" },
      { Format: "subrip", Method: "External" },
      { Format: "ass", Method: "External" },
      { Format: "ssa", Method: "External" },
    ],
    ResponseProfiles: [],
  };
}

export type PlayMode = "direct" | "remux" | "transcode";

/** Which way Jellyfin decided to deliver a media source. */
export function playMode(ms: { SupportsDirectPlay?: boolean; SupportsDirectStream?: boolean }): PlayMode {
  return ms.SupportsDirectPlay ? "direct" : ms.SupportsDirectStream ? "remux" : "transcode";
}
