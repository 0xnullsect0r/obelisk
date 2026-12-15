import { HttpError, route } from "@/lib/api";
import { jfFetch } from "@/lib/stream";

/** Text subtitles as WebVTT: /api/v1/subtitles/:id/:mediaSourceId/:index.vtt */
export const GET = route<{ id: string; mediaSourceId: string; file: string }>({ auth: "any" }, async ({ req, params }) => {
  const m = /^(\d{1,3})\.vtt$/.exec(params.file);
  if (!m || !/^[0-9a-f-]{32,36}$/i.test(params.id) || !/^[0-9a-f-]{32,36}$/i.test(params.mediaSourceId)) throw new HttpError(404, "not found");
  const up = await jfFetch(`/Videos/${params.id}/${params.mediaSourceId}/Subtitles/${m[1]}/0/Stream.vtt`, { signal: req.signal });
  if (!up.ok) throw new HttpError(up.status === 404 ? 404 : 502, "subtitle unavailable");
  return new Response(up.body, { headers: { "content-type": "text/vtt; charset=utf-8", "cache-control": "private, max-age=3600" } });
});
