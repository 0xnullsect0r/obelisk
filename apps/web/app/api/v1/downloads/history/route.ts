import { arr } from "@obelisk/backends";
import { json, route } from "@/lib/api";

interface H { id: number; date: string; eventType: string; sourceTitle: string; quality?: { quality?: { name?: string } }; movieId?: number; episodeId?: number; seriesId?: number; albumId?: number; data?: Record<string, string> }
const ID: Record<string, keyof H> = { radarr: "movieId", sonarr: "episodeId", lidarr: "albumId" };

/** Recent grabs, imports and failures across the three arrs (failed ones offer "pick release"). */
export const GET = route({ auth: "any" }, async () => {
  const names = ["radarr", "sonarr", "lidarr"] as const;
  const lists = await Promise.all(
    names.map((n) =>
      arr<{ records: H[] }>(n, "GET", "history", { query: { pageSize: 40, sortKey: "date", sortDirection: "descending" } })
        .then((r) => r.records.map((h) => ({
          arr: n, id: h.id, date: h.date, event: h.eventType, title: h.sourceTitle, quality: h.quality?.quality?.name ?? null,
          itemId: (h[ID[n]] as number | undefined) ?? null, failed: /failed/i.test(h.eventType), message: h.data?.message ?? null,
        })))
        .catch(() => []),
    ),
  );
  return json({ items: lists.flat().sort((a, b) => b.date.localeCompare(a.date)).slice(0, 100) });
});
