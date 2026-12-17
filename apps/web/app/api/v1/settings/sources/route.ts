import { z } from "zod";
import { arr, worker } from "@obelisk/backends";
import { body, json, route } from "@/lib/api";
import { buildIndexer } from "@/lib/prowlarr";

interface Indexer { id: number; name: string; protocol?: string; enable: boolean; privacy?: string; definitionName?: string; implementationName?: string; priority?: number }
interface Status { services?: { Service?: string; State?: string; Health?: string; Status?: string }[]; vpn?: unknown }

/** Configured indexers (Prowlarr) + Soulseek and VPN state. Owner only (device tokens never). */
export const GET = route({ auth: "owner" }, async () => {
  const [indexers, status] = await Promise.all([
    arr<Indexer[]>("prowlarr", "GET", "indexer"),
    worker<Status>("GET", "/status").catch(() => null),
  ]);
  return json({
    indexers: indexers.map((i) => ({ id: i.id, name: i.name, protocol: i.protocol ?? null, enabled: i.enable, privacy: i.privacy ?? null, definition: i.definitionName ?? i.implementationName ?? null, priority: i.priority ?? null })),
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
  const created = await arr<Indexer>("prowlarr", "POST", "indexer", { body: await buildIndexer(b.definition, b.name, b.fields, b.enable), timeoutMs: 60000 });
  return json({ id: created.id, name: created.name }, 201);
});
