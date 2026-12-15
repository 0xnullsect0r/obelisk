import { z } from "zod";
import { arr, getSetting, setSetting } from "@obelisk/backends";
import { body, json, route } from "@/lib/api";
import type { QualitySettings } from "@/lib/arr";

const NAMES = ["radarr", "sonarr", "lidarr"] as const;

/** Each arr's profiles + root folders and the saved defaults for "Get". */
export const GET = route({ auth: "any" }, async () => {
  const saved = getSetting<QualitySettings>("quality", {});
  const out: Record<string, unknown> = {};
  await Promise.all(
    NAMES.map(async (n) => {
      try {
        const [profiles, roots, meta] = await Promise.all([
          arr<{ id: number; name: string }[]>(n, "GET", "qualityprofile"),
          arr<{ id: number; path: string; freeSpace?: number }[]>(n, "GET", "rootfolder"),
          n === "lidarr" ? arr<{ id: number; name: string }[]>(n, "GET", "metadataprofile") : Promise.resolve(null),
        ]);
        out[n] = {
          available: true,
          profiles: profiles.map((p) => ({ id: p.id, name: p.name })),
          rootFolders: roots.map((r) => ({ path: r.path, freeBytes: r.freeSpace ?? null })),
          metadataProfiles: meta?.map((p) => ({ id: p.id, name: p.name })) ?? null,
          chosen: { profileId: saved[n]?.profileId ?? profiles[0]?.id ?? null, rootFolder: saved[n]?.rootFolder ?? roots[0]?.path ?? null, metadataProfileId: saved[n]?.metadataProfileId ?? meta?.[0]?.id ?? null },
        };
      } catch {
        out[n] = { available: false };
      }
    }),
  );
  return json(out);
});

const Choice = z.object({ profileId: z.number().int().optional(), rootFolder: z.string().max(500).optional(), metadataProfileId: z.number().int().optional() });

export const PUT = route({ auth: "owner" }, async ({ req }) => {
  const b = await body(req, z.object({ radarr: Choice.optional(), sonarr: Choice.optional(), lidarr: Choice.optional() }));
  setSetting("quality", { ...getSetting<QualitySettings>("quality", {}), ...b });
  return json({ ok: true });
});
