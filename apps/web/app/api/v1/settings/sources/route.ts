import { z } from "zod";
import { arr, worker } from "@obelisk/backends";
import { body, HttpError, json, route } from "@/lib/api";
import { CLOUDFLARE_DEFINITIONS, FLAKY_DEFINITIONS, flareSolverr, submitIndexer } from "@/lib/prowlarr";

interface Indexer { id: number; name: string; tags?: number[]; protocol?: string; enable: boolean; privacy?: string; definitionName?: string; implementationName?: string; priority?: number }
interface Status { services?: { Service?: string; State?: string; Health?: string; Status?: string }[]; vpn?: unknown }

/** Configured indexers (Prowlarr) + Soulseek and VPN state. Owner only (device tokens never). */
export const GET = route({ auth: "owner" }, async () => {
  const [indexers, status, fs] = await Promise.all([
    arr<Indexer[]>("prowlarr", "GET", "indexer"),
    worker<Status>("GET", "/status").catch(() => null),
    flareSolverr().catch(() => ({ tagId: null, proxy: false })),
  ]);
  return json({
    indexers: indexers.map((i) => {
      const definition = i.definitionName ?? i.implementationName ?? null;
      return { id: i.id, name: i.name, protocol: i.protocol ?? null, enabled: i.enable, privacy: i.privacy ?? null, definition, priority: i.priority ?? null,
        flaresolverr: fs.tagId != null && !!i.tags?.includes(fs.tagId), flaky: !!definition && FLAKY_DEFINITIONS.has(definition),
        needsFlaresolverr: !!definition && CLOUDFLARE_DEFINITIONS.has(definition) };
    }),
    flaresolverr: { ready: fs.proxy, health: (() => { const c = status?.services?.find((x) => x.Service === "flaresolverr"); return c ? (c.Health || c.State || null) : null; })() },
    soulseek: (() => {
      const s = status?.services?.find((c) => c.Service === "slskd");
      const net = (status as { soulseek?: { loggedIn: boolean; state: string | null } | null } | null)?.soulseek ?? null;
      return s ? { state: s.State ?? null, health: s.Health ?? null, status: s.Status ?? null, loggedIn: net?.loggedIn ?? null, network: net?.state ?? null } : null;
    })(),
    vpn: status?.vpn ?? null,
  });
});

const AddBody = z.object({ definition: z.string().min(1).max(120), name: z.string().max(120).optional(), fields: z.record(z.string(), z.unknown()).default({}), enable: z.boolean().default(true) });

export const POST = route({ auth: "owner" }, async ({ req }) => {
  const b = await body(req, AddBody);
  const r = await submitIndexer<Indexer>("indexer", b.definition, b.name, b.fields, b.enable);
  if (!r.ok) throw new HttpError(422, r.errors.join(" "), { errors: r.errors, flaresolverr: r.flaresolverr });
  return json({ id: r.data.id, name: r.data.name, flaresolverr: r.flaresolverr }, 201);
});
