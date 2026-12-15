import { HttpError, route } from "@/lib/api";
import { allowedImageHost } from "@/lib/arr";

/** Artwork from metadata hosts (TMDB, TVDB, fanart.tv, Cover Art Archive…), so the browser talks to Obelisk only. */
export const GET = route({ auth: "any" }, async ({ req }) => {
  const u = req.nextUrl.searchParams.get("u") ?? "";
  if (!allowedImageHost(u)) throw new HttpError(400, "image host not allowed");
  const up = await fetch(u, { signal: AbortSignal.timeout(15000), redirect: "error" }).catch(() => null);
  const ct = up?.headers.get("content-type") ?? "";
  if (!up?.ok || !/^image\/(jpeg|png|webp|gif|avif)\b/.test(ct)) throw new HttpError(502, "image unavailable");   // never SVG: it can carry script
  return new Response(up.body, { headers: { "content-type": ct, "cache-control": "private, max-age=86400" } });
});
