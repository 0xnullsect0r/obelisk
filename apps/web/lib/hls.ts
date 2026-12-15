/**
 * HLS playlist rewriting for the stream proxy (pure; unit-tested). Every URI in a Jellyfin playlist
 * (segment lines and URI="…" attributes) is resolved against the upstream playlist URL and, when it
 * points into Jellyfin, rewritten to /api/v1/stream/<path>?<query> with any api key removed. URIs
 * that leave Jellyfin are dropped (a comment stays in their place) so nothing reaches an outside host.
 */
export const STREAM_PREFIX = "/api/v1/stream/";
const SECRET_PARAMS = new Set(["api_key", "apikey", "x-emby-token", "x-mediabrowser-token", "token"]);

export function stripSecrets(q: URLSearchParams): URLSearchParams {
  const out = new URLSearchParams();
  for (const [k, v] of q) if (!SECRET_PARAMS.has(k.toLowerCase())) out.append(k, v);
  return out;
}

/** Maps one URI; null when it points outside Jellyfin. */
export function mapUri(uri: string, upstream: URL, jellyfinBase: URL): string | null {
  let u: URL;
  try {
    u = new URL(uri, upstream);
  } catch {
    return null;
  }
  if (u.origin !== jellyfinBase.origin) return null;
  const basePath = jellyfinBase.pathname.replace(/\/+$/, "");
  if (basePath && !u.pathname.startsWith(basePath + "/")) return null;
  const path = u.pathname.slice(basePath.length).replace(/^\/+/, "");
  const q = stripSecrets(u.searchParams).toString();
  return STREAM_PREFIX + path + (q ? `?${q}` : "");
}

export function rewritePlaylist(text: string, upstream: URL, jellyfinBase: URL): string {
  return text
    .split(/\r?\n/)
    .map((line) => {
      const t = line.trim();
      if (!t) return line;
      if (t.startsWith("#")) {
        return line.replace(/URI="([^"]*)"/g, (_m, uri: string) => {
          const m = mapUri(uri, upstream, jellyfinBase);
          return m ? `URI="${m}"` : `URI=""`;
        });
      }
      return mapUri(t, upstream, jellyfinBase) ?? "# (removed: outside Jellyfin)";
    })
    .join("\n");
}

/** Only media paths may be proxied (never the rest of the Jellyfin API). */
const ID = "[0-9a-fA-F]{32}|[0-9a-fA-F-]{36}";
const ALLOWED = new RegExp(
  `^(videos|audio)/(${ID})/(` +
    [
      "stream(\\.(mp4|m4v|mkv|webm|mov|ts|mp3|m4a|aac|flac|ogg|opus|oga|wav))?",
      "universal(\\.(mp3|m4a|aac|flac|ogg|opus|oga|wav|webm))?",
      "(master|main|live)\\.m3u8",
      "hls1/[A-Za-z0-9_-]{1,64}/-?\\d{1,7}\\.(ts|mp4|m4s|aac|mp3|vtt)",
      "hls/[A-Za-z0-9_-]{1,64}/[A-Za-z0-9_-]{1,64}\\.(ts|mp4|m4s|aac|mp3)",
      `(${ID})/Subtitles/\\d{1,3}/(\\d{1,12}/)?(subtitles\\.m3u8|Stream\\.vtt)`,
    ].join("|") +
    ")$",
  "i",
);
export const allowedStreamPath = (p: string): boolean => ALLOWED.test(p);
