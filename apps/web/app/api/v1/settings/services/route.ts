import { worker } from "@obelisk/backends";
import { json, route } from "@/lib/api";

interface C { Service?: string; State?: string; Health?: string; Image?: string; Status?: string }

/** Container health, image tags and provisioning steps (worker /status). */
export const GET = route({ auth: "any" }, async () => {
  const s = await worker<{ provision?: unknown[]; services?: C[]; version?: string }>("GET", "/status");
  return json({
    services: (s.services ?? []).map((c) => ({ name: c.Service ?? "?", state: c.State ?? null, health: c.Health || null, image: c.Image ?? null, status: c.Status ?? null })),
    provision: s.provision ?? [],
    workerVersion: s.version ?? null,
  });
});
