import { arr } from "@obelisk/backends";
import { HttpError, json, route } from "@/lib/api";

interface Rel {
  guid: string; indexerId: number; indexer?: string; title: string; size?: number; seeders?: number; leechers?: number; protocol?: string;
  quality?: { quality?: { name?: string } }; ageHours?: number; age?: number; rejected?: boolean; rejections?: string[]; approved?: boolean; customFormatScore?: number;
}

/**
 * Manual search ("pick release"): radarr itemId = movieId, sonarr itemId = episodeId (or
 * seriesId with ?season=N for a whole season), lidarr itemId = albumId.
 */
export const GET = route<{ source: string; id: string }>({ auth: "any" }, async ({ req, params }) => {
  const id = Number(params.id);
  if (!Number.isInteger(id) || id <= 0) throw new HttpError(400, "bad id");
  const season = req.nextUrl.searchParams.get("season");
  let query: Record<string, number>;
  if (params.source === "radarr") query = { movieId: id };
  else if (params.source === "sonarr") query = season !== null ? { seriesId: id, seasonNumber: Number(season) } : { episodeId: id };
  else if (params.source === "lidarr") query = { albumId: id };
  else throw new HttpError(400, "releases come from radarr, sonarr or lidarr");
  const list = await arr<Rel[]>(params.source, "GET", "release", { query, timeoutMs: 240000 });
  return json({
    items: list.map((r) => ({
      guid: r.guid, indexerId: r.indexerId, indexer: r.indexer ?? null, title: r.title, sizeBytes: r.size ?? null, seeders: r.seeders ?? null, leechers: r.leechers ?? null,
      protocol: r.protocol ?? null, quality: r.quality?.quality?.name ?? null, ageDays: r.age ?? null, approved: !!r.approved, rejections: r.rejections ?? [], score: r.customFormatScore ?? null,
    })),
  });
});
