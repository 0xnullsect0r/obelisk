import { z } from "zod";
import { worker } from "@obelisk/backends";
import { body, json, route } from "@/lib/api";

export const GET = route({ auth: "any" }, async () => json(await worker("GET", "/backups")));

export const POST = route({ auth: "owner" }, async ({ req }) => {
  const b = await body(req, z.object({ kind: z.string().regex(/^[a-z0-9-]{1,32}$/) }));
  return json(await worker("POST", "/backups/run", { body: b }), 202);
});
