import { HttpError, route } from "@/lib/api";
import { jfFetch } from "@/lib/stream";

const TYPES = new Set(["Primary", "Backdrop", "Thumb", "Logo", "Banner", "Art"]);

/** Image proxy: tagged URLs are immutable (the tag changes with the image). */
export const GET = route<{ id: string; type: string }>({ auth: "any" }, async ({ req, params }) => {
  if (!/^[0-9a-f-]{32,36}$/i.test(params.id) || !TYPES.has(params.type)) throw new HttpError(400, "bad image");
  const sp = req.nextUrl.searchParams;
  const w = Math.min(1920, Math.max(32, Number(sp.get("w")) || 400));
  const tag = sp.get("tag")?.slice(0, 64);
  const q = new URLSearchParams({ fillWidth: String(w), quality: "85" });
  if (tag) q.set("tag", tag);
  const up = await jfFetch(`/Items/${params.id}/Images/${params.type}?${q}`, { signal: req.signal, headers: { "if-none-match": req.headers.get("if-none-match") ?? "" } });
  if (up.status === 404) return new Response(null, { status: 404 });
  if (!up.ok && up.status !== 304) throw new HttpError(502, "image unavailable");
  const upType = up.headers.get("content-type") ?? "image/jpeg";
  if (up.status !== 304 && !/^image\/(jpeg|png|webp|gif|avif)\b/.test(upType)) throw new HttpError(502, "image unavailable");
  const h = new Headers({ "content-type": upType, "cache-control": tag ? "private, max-age=31536000, immutable" : "private, max-age=3600" });
  const etag = up.headers.get("etag");
  if (etag) h.set("etag", etag);
  return new Response(up.status === 304 ? null : up.body, { status: up.status, headers: h });
});
