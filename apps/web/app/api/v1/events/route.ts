import { backends } from "@obelisk/backends";
import { route } from "@/lib/api";

/** Live updates: the worker's SSE feed, piped through as-is (it carries nothing secret). */
export const dynamic = "force-dynamic";
export const GET = route({ auth: "any" }, async ({ req }) => {
  const w = backends.worker();
  let up: Response;
  try {
    up = await fetch(`${w.url.replace(/\/+$/, "")}/events`, { headers: { authorization: `Bearer ${w.token}`, accept: "text/event-stream" }, signal: req.signal });
  } catch {
    up = new Response(null, { status: 503 });
  }
  if (!up.ok || !up.body) {
    // Tell EventSource to retry in 10 s rather than fail hard.
    return new Response("retry: 10000\nevent: unavailable\ndata: {}\n\n", { headers: { "content-type": "text/event-stream", "cache-control": "no-store" } });
  }
  return new Response(up.body, { headers: { "content-type": "text/event-stream", "cache-control": "no-store, no-transform", "x-accel-buffering": "no" } });
});
