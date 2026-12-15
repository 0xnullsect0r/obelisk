import { HttpError, route } from "@/lib/api";
import { allowedStreamPath } from "@/lib/hls";
import { proxyStream } from "@/lib/stream";

/** Media streams (session cookie or device bearer): only Jellyfin's Videos/Audio media paths. */
export const dynamic = "force-dynamic";
const handler = route<{ path: string[] }>({ auth: "any" }, ({ req, params }) => {
  const path = params.path.join("/");
  if (path.includes("..") || !allowedStreamPath(path)) throw new HttpError(404, "not found");
  return proxyStream(req, path, req.nextUrl.searchParams);
});
export const GET = handler;
export const HEAD = handler;
