import { z } from "zod";
import { worker } from "@obelisk/backends";
import { body, json, route } from "@/lib/api";

export const PUT = route({ auth: "any" }, async ({ req }) => {
  const b = await body(req, z.object({ on: z.boolean() }));
  return json((await worker("PUT", "/discs/auto-archive", { body: b })) ?? { ok: true });
});
