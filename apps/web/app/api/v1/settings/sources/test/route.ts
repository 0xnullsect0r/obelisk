import { z } from "zod";
import { arrEndpoint } from "@obelisk/backends";
import { body, HttpError, json, route } from "@/lib/api";
import { buildIndexer } from "@/lib/prowlarr";

/**
 * Tests a definition + values without saving (Prowlarr POST /indexer/test). Called with a raw
 * fetch so Prowlarr's validation messages (a JSON array on 400) reach the owner in full.
 */
export const POST = route({ auth: "owner", limit: ["srctest", 30, 300] }, async ({ req }) => {
  const b = await body(req, z.object({ definition: z.string().min(1).max(120), name: z.string().max(120).optional(), fields: z.record(z.string(), z.unknown()).default({}) }));
  const ep = arrEndpoint("prowlarr");
  const res = await fetch(new URL("indexer/test", ep.baseUrl), {
    method: "POST",
    headers: { ...ep.headers, "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify(await buildIndexer(b.definition, b.name, b.fields)),
    signal: AbortSignal.timeout(90000),
  }).catch(() => null);
  if (!res) throw new HttpError(503, "Prowlarr is unavailable", { service: "prowlarr" });
  if (res.ok) return json({ ok: true });
  if (res.status !== 400) throw new HttpError(502, "Prowlarr is unavailable", { service: "prowlarr" });
  const raw = (await res.json().catch(() => [])) as { errorMessage?: string }[];
  const errors = Array.isArray(raw) ? raw.map((x) => x.errorMessage ?? "").filter(Boolean) : [];
  return json({ ok: false, errors: errors.length ? errors : ["The indexer test failed."] });
});
