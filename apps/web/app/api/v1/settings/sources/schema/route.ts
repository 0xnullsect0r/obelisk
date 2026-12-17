import { json, route } from "@/lib/api";
import { CLOUDFLARE_DEFINITIONS, keyOf, schemas } from "@/lib/prowlarr";

/** Available indexer definitions (no fields; filter with ?q=). */
export const GET = route({ auth: "owner" }, async ({ req }) => {
  const q = (req.nextUrl.searchParams.get("q") ?? "").toLowerCase().trim();
  const list = (await schemas())
    .map((s) => ({ definition: keyOf(s), name: s.name ?? keyOf(s), protocol: s.protocol ?? null, privacy: s.privacy ?? null, description: s.description ?? null, cloudflare: CLOUDFLARE_DEFINITIONS.has(keyOf(s)) }))
    .filter((s) => !q || s.name.toLowerCase().includes(q) || s.definition.toLowerCase().includes(q));
  return json({ items: list.slice(0, 200), total: list.length });
});
