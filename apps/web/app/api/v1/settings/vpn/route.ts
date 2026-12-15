import { z } from "zod";
import { worker } from "@obelisk/backends";
import { body, json, route } from "@/lib/api";

export const GET = route({ auth: "any" }, async () => json((await worker<{ vpn: unknown }>("GET", "/status")).vpn));

/** Route downloads through ProtonVPN (worker recreates qBittorrent/slskd behind gluetun). */
export const POST = route({ auth: "owner" }, async ({ req }) => {
  const b = await body(req, z.object({ on: z.boolean() }));
  return json(await worker("POST", "/vpn", { body: b, timeoutMs: 180000 }));
});
