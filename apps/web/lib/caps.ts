"use client";
/** What this browser can decode, for the server's Jellyfin device profile (lib/profile.ts). */
export function browserCaps(): { video: string[]; audio: string[]; containers: string[] } {
  const v = document.createElement("video");
  const a = document.createElement("audio");
  const ms = (t: string) => (typeof MediaSource !== "undefined" && MediaSource.isTypeSupported(t)) || v.canPlayType(t) === "probably";
  const video: string[] = [];
  if (ms('video/mp4; codecs="avc1.640028"')) video.push("h264");
  if (ms('video/mp4; codecs="hvc1.1.6.L120.90"') || ms('video/mp4; codecs="hev1.1.6.L120.90"')) video.push("hevc");
  if (ms('video/webm; codecs="vp9"') || ms('video/mp4; codecs="vp09.00.10.08"')) video.push("vp9");
  if (ms('video/mp4; codecs="av01.0.08M.08"')) video.push("av1");
  const audio: string[] = [];
  const au = (t: string) => a.canPlayType(t) !== "" || ms(t);
  if (au('audio/mp4; codecs="mp4a.40.2"')) audio.push("aac");
  if (au("audio/mpeg")) audio.push("mp3");
  if (au('audio/webm; codecs="opus"') || au('audio/ogg; codecs="opus"')) audio.push("opus");
  if (au("audio/flac") || au('audio/mp4; codecs="flac"')) audio.push("flac");
  if (au('audio/ogg; codecs="vorbis"')) audio.push("vorbis");
  if (au('audio/mp4; codecs="ac-3"')) audio.push("ac3");
  if (au('audio/mp4; codecs="ec-3"')) audio.push("eac3");
  return { video, audio, containers: ["mp4", "webm"] };
}
