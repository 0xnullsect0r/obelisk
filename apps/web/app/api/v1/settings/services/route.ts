import { worker } from "@obelisk/backends";
import { json, route } from "@/lib/api";

interface C { Service?: string; State?: string; Health?: string; Image?: string; Status?: string }

/** Container health, image tags and provisioning steps (worker /status). */
export const GET = route({ auth: "any" }, async () => {
  const s = await worker<{ provision?: unknown[]; services?: C[]; version?: string; updates?: { image: string; latest: string | null; checkedAt: number }[] }>("GET", "/status");
  const up = new Map((s.updates ?? []).map((u) => [u.image, u]));
  return json({
    services: (s.services ?? []).map((c) => ({ name: c.Service ?? "?",
      // "init" is a one-shot (config files before first start): exited with 0 is its success state.
      state: c.Service === "init" && c.State === "exited" && /Exited \(0\)/.test(c.Status ?? "") ? "completed" : c.State ?? null, health: c.Health || null, image: c.Image ?? null, status: c.Status ?? null, update: (c.Image && up.get(c.Image)?.latest) || null })),
    updatesCheckedAt: (s.updates ?? [])[0]?.checkedAt ?? null,
    provision: s.provision ?? [],
    workerVersion: s.version ?? null,
  });
});
