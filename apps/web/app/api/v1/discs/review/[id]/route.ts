import { z } from "zod";
import { worker } from "@obelisk/backends";
import { body, HttpError, json, route } from "@/lib/api";

const Body = z.object({
  type: z.enum(["movie", "tv", "music"]),
  title: z.string().trim().min(1).max(200),
  year: z.number().int().min(1870).max(2100).optional(),
  season: z.number().int().min(0).max(200).optional(),
  episode: z.number().int().min(0).max(5000).optional(),
  artist: z.string().trim().max(200).optional(),
});

export const POST = route<{ id: string }>({ auth: "any" }, async ({ req, params }) => {
  if (!/^\d{1,12}$/.test(params.id)) throw new HttpError(400, "bad id");
  return json((await worker("POST", `/review/${params.id}`, { body: await body(req, Body) })) ?? { ok: true });
});
