import "server-only";
import { backends, jellyfinAuthHeader, jellyfinOwner, ownerDeviceId } from "@obelisk/backends";
import { rewritePlaylist, stripSecrets } from "./hls";

/** Raw fetch to Jellyfin as the owner (no body timeout: streams run as long as they run). */
export async function jfFetch(pathAndQuery: string, init: { method?: string; headers?: Record<string, string>; signal?: AbortSignal; body?: BodyInit } = {}): Promise<Response> {
  const base = backends.jellyfin().url.replace(/\/+$/, "");
  const go = async (force: boolean) => {
    const a = await jellyfinOwner(force);
    const headers: Record<string, string> = { authorization: jellyfinAuthHeader(a.AccessToken, ownerDeviceId()) };
    for (const [k, v] of Object.entries(init.headers ?? {})) if (v) headers[k] = v;
    return fetch(`${base}/${pathAndQuery.replace(/^\/+/, "")}`, { method: init.method ?? "GET", headers, body: init.body, signal: init.signal, redirect: "follow" });
  };
  const r = await go(false);
  if (r.status !== 401) return r;
  await r.body?.cancel();
  return go(true);
}

const PASS_REQ = ["range", "if-range", "if-none-match", "if-modified-since"];
const PASS_RES = ["content-type", "content-length", "content-range", "accept-ranges", "etag", "last-modified", "content-disposition"];

/**
 * Pipes a Jellyfin media response through, unbuffered, with Range passthrough. Playlists
 * (.m3u8 or an mpegurl content type) are rewritten so every URI points back at /api/v1/stream/.
 */
export async function proxyStream(req: Request, path: string, search: URLSearchParams): Promise<Response> {
  const q = stripSecrets(search).toString();
  const headers: Record<string, string> = {};
  for (const h of PASS_REQ) {
    const v = req.headers.get(h);
    if (v) headers[h] = v;
  }
  const up = await jfFetch(`${path}${q ? `?${q}` : ""}`, { headers, signal: req.signal, method: req.method === "HEAD" ? "HEAD" : "GET" });
  const ct = up.headers.get("content-type") ?? "";
  const isPlaylist = /mpegurl/i.test(ct) || /\.m3u8$/.test(path);
  const out = new Headers({ "cache-control": "no-store" });
  if (isPlaylist && up.ok) {
    const base = new URL(backends.jellyfin().url.replace(/\/*$/, "/"));
    const upstreamUrl = new URL(up.url || new URL(path, base).toString());
    const text = rewritePlaylist(await up.text(), upstreamUrl, base);
    out.set("content-type", "application/vnd.apple.mpegurl");
    return new Response(text, { status: 200, headers: out });
  }
  for (const h of PASS_RES) {
    const v = up.headers.get(h);
    if (v) out.set(h, v);
  }
  if (!up.ok && up.status !== 206 && up.status !== 304) {
    await up.body?.cancel();
    return new Response(JSON.stringify({ error: "stream unavailable", status: up.status }), { status: up.status === 404 ? 404 : 502, headers: { "content-type": "application/json" } });
  }
  return new Response(req.method === "HEAD" ? null : up.body, { status: up.status, headers: out });
}
