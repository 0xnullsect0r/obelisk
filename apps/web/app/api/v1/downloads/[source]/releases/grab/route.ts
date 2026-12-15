import { z } from "zod";
import { arr } from "@obelisk/backends";
import { body, HttpError, json, route } from "@/lib/api";

export const POST = route<{ source: string }>({ auth: "any" }, async ({ req, params }) => {
  if (params.source !== "radarr" && params.source !== "sonarr" && params.source !== "lidarr") throw new HttpError(400, "bad source");
  const b = await body(req, z.object({ guid: z.string().min(1).max(2000), indexerId: z.number().int() }));
  await arr(params.source, "POST", "release", { body: { guid: b.guid, indexerId: b.indexerId }, timeoutMs: 60000 });
  return json({ ok: true }, 201);
});
