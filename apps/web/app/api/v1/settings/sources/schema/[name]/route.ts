import { HttpError, json, route } from "@/lib/api";
import { CLOUDFLARE_DEFINITIONS, FLAKY_DEFINITIONS, keyOf, mapField, schemas } from "@/lib/prowlarr";

/** One definition with its fields, to render the add form. */
export const GET = route<{ name: string }>({ auth: "owner" }, async ({ params }) => {
  const s = (await schemas()).find((x) => keyOf(x) === params.name);
  if (!s) throw new HttpError(404, "unknown indexer definition");
  return json({ definition: keyOf(s), name: s.name ?? keyOf(s), protocol: s.protocol ?? null, privacy: s.privacy ?? null, description: s.description ?? null, cloudflare: CLOUDFLARE_DEFINITIONS.has(keyOf(s)), flaky: FLAKY_DEFINITIONS.has(keyOf(s)), fields: s.fields.filter((f) => f.hidden !== "hidden").map(mapField) });
});
