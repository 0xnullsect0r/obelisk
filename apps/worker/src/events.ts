// In-process SSE hub. Web proxies /events to the browser; nothing secret is ever emitted.
import type { ServerResponse } from "node:http";

const clients = new Set<ServerResponse>();
export const clientCount = () => clients.size;

export function emit(type: string, data: unknown) {
  const msg = `event: ${type}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const c of clients) c.write(msg);
}
export function subscribe(res: ServerResponse, initial: () => Promise<[string, unknown][]>) {
  res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache, no-transform", connection: "keep-alive", "x-accel-buffering": "no" });
  res.write(": obelisk\n\n");
  clients.add(res);
  const ping = setInterval(() => res.write(": ping\n\n"), 20000);
  res.on("close", () => { clients.delete(res); clearInterval(ping); });
  initial().then((evs) => { for (const [t, d] of evs) res.write(`event: ${t}\ndata: ${JSON.stringify(d)}\n\n`); }).catch(() => {});
}
