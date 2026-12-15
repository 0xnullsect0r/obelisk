import { z } from "zod";
import { worker } from "@obelisk/backends";
import { body, HttpError, json, route } from "@/lib/api";

/** Queue an offline copy (original if direct-playable, else a transcode on the worker). Rate-limited: CPU bound. */
export const POST = route<{ itemId: string }>({ auth: "any", limit: ["offline", 30, 3600] }, async ({ req, params }) => {
  if (!/^[0-9a-f-]{32,36}$/i.test(params.itemId)) throw new HttpError(400, "bad id");
  const b = await body(req, z.object({ profile: z.enum(["original", "720p", "1080p", "music-opus", "music-aac"]).default("original") }));
  return json(await worker("POST", "/offline", { body: { itemId: params.itemId, profile: b.profile } }), 202);
});
