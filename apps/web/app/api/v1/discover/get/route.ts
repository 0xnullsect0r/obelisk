import { z } from "zod";
import { body, json, route } from "@/lib/api";
import { getItem } from "@/lib/arr";

export const POST = route({ auth: "any", limit: ["get", 60, 300] }, async ({ req }) => {
  const b = await body(req, z.object({ kind: z.enum(["movie", "tv", "artist", "album"]), foreignId: z.string().regex(/^[0-9a-zA-Z-]{1,64}$/) }));
  return json(await getItem(b.kind, b.foreignId), 201);
});
