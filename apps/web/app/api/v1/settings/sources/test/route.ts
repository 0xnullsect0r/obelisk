import { z } from "zod";
import { body, json, route } from "@/lib/api";
import { submitIndexer } from "@/lib/prowlarr";

/** Tests a definition + values without saving (Prowlarr POST /indexer/test), through FlareSolverr if the site needs it. */
export const POST = route({ auth: "owner", limit: ["srctest", 30, 300] }, async ({ req }) => {
  const b = await body(req, z.object({ definition: z.string().min(1).max(120), name: z.string().max(120).optional(), fields: z.record(z.string(), z.unknown()).default({}) }));
  const r = await submitIndexer("indexer/test", b.definition, b.name, b.fields);
  return json(r.ok ? { ok: true, flaresolverr: r.flaresolverr } : { ok: false, errors: r.errors, flaresolverr: r.flaresolverr });
});
