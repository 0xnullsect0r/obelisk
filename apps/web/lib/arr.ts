import "server-only";
import { arr, getSetting, type ArrName } from "@obelisk/backends";
import { HttpError } from "./api";

/** Requests: Radarr/Sonarr/Lidarr lookup + add, mapped. No arr URL or key ever leaves the server. */
export type Kind = "movie" | "tv" | "artist" | "album";
export const ARR_FOR: Record<Kind, Exclude<ArrName, "prowlarr">> = { movie: "radarr", tv: "sonarr", artist: "lidarr", album: "lidarr" };

export interface QualityChoice { profileId?: number; rootFolder?: string; metadataProfileId?: number }
export type QualitySettings = Partial<Record<"radarr" | "sonarr" | "lidarr", QualityChoice>>;

interface Profile { id: number; name: string }
interface Root { id: number; path: string; freeSpace?: number }

/** The profile + root folder to add with: the saved choice, else the arr's first profile / root folder. */
export async function defaultsFor(name: "radarr" | "sonarr" | "lidarr") {
  const saved = getSetting<QualitySettings>("quality", {})[name] ?? {};
  const [profiles, roots, meta] = await Promise.all([
    arr<Profile[]>(name, "GET", "qualityprofile"),
    arr<Root[]>(name, "GET", "rootfolder"),
    name === "lidarr" ? arr<Profile[]>(name, "GET", "metadataprofile") : Promise.resolve([] as Profile[]),
  ]);
  const profileId = profiles.find((p) => p.id === saved.profileId)?.id ?? profiles[0]?.id;
  const rootFolder = roots.find((r) => r.path === saved.rootFolder)?.path ?? roots[0]?.path;
  const metadataProfileId = meta.find((p) => p.id === saved.metadataProfileId)?.id ?? meta[0]?.id;
  if (!profileId || !rootFolder) throw new HttpError(409, `${name} has no quality profile or root folder yet. Check Settings → Services.`);
  return { profileId, rootFolder, metadataProfileId };
}

type Img = { coverType: string; remoteUrl?: string; url?: string };
const IMG_HOSTS = ["image.tmdb.org", "artworks.thetvdb.com", "thetvdb.com", "assets.fanart.tv", "coverartarchive.org", "lastfm.freetls.fastly.net", "i.scdn.co", "www.theaudiodb.com", "r2.theaudiodb.com"];
export const allowedImageHost = (u: string) => {
  try {
    const x = new URL(u);
    return x.protocol === "https:" && IMG_HOSTS.includes(x.hostname);
  } catch {
    return false;
  }
};
export function poster(images: Img[] | undefined, types = ["poster", "cover", "fanart"]): string | null {
  for (const t of types) {
    const i = images?.find((x) => x.coverType === t && x.remoteUrl && allowedImageHost(x.remoteUrl));
    if (i?.remoteUrl) return `/api/v1/discover/image?u=${encodeURIComponent(i.remoteUrl)}`;
  }
  return null;
}

export type Status = "in-library" | "downloading" | "wanted" | "not-added";
export interface DiscoverResult {
  kind: Kind;
  foreignId: string;
  title: string;
  year: number | null;
  overview: string | null;
  image: string | null;
  subtitle: string | null;
  status: Status;
}

async function queueIds(name: "radarr" | "sonarr" | "lidarr", field: string): Promise<Set<number>> {
  try {
    const q = await arr<{ records: Record<string, number>[] }>(name, "GET", "queue", { query: { pageSize: 500 } });
    return new Set(q.records.map((r) => r[field]).filter(Boolean));
  } catch {
    return new Set();
  }
}

export async function search(kind: "movie" | "tv" | "music", term: string): Promise<DiscoverResult[]> {
  if (kind === "movie") {
    type M = { id?: number; tmdbId: number; title: string; year?: number; overview?: string; images?: Img[]; hasFile?: boolean; monitored?: boolean; studio?: string };
    const [list, q] = await Promise.all([arr<M[]>("radarr", "GET", "movie/lookup", { query: { term } }), queueIds("radarr", "movieId")]);
    return list.slice(0, 40).map((m) => ({
      kind: "movie", foreignId: String(m.tmdbId), title: m.title, year: m.year || null, overview: m.overview ?? null, image: poster(m.images), subtitle: m.studio ?? null,
      status: !m.id ? "not-added" : m.hasFile ? "in-library" : q.has(m.id) ? "downloading" : "wanted",
    }));
  }
  if (kind === "tv") {
    type S = { id?: number; tvdbId: number; title: string; year?: number; overview?: string; images?: Img[]; network?: string; statistics?: { episodeFileCount?: number; episodeCount?: number } };
    const [list, q] = await Promise.all([arr<S[]>("sonarr", "GET", "series/lookup", { query: { term } }), queueIds("sonarr", "seriesId")]);
    return list.filter((s) => s.tvdbId).slice(0, 40).map((s) => ({
      kind: "tv", foreignId: String(s.tvdbId), title: s.title, year: s.year || null, overview: s.overview ?? null, image: poster(s.images), subtitle: s.network ?? null,
      status: !s.id ? "not-added" : q.has(s.id) ? "downloading" : (s.statistics?.episodeFileCount ?? 0) > 0 ? "in-library" : "wanted",
    }));
  }
  type A = { id?: number; foreignArtistId: string; artistName: string; overview?: string; images?: Img[]; disambiguation?: string; statistics?: { trackFileCount?: number } };
  type B = { id?: number; foreignAlbumId: string; title: string; releaseDate?: string; overview?: string; images?: Img[]; artist?: { artistName: string }; statistics?: { trackFileCount?: number }; monitored?: boolean };
  const [artists, albums, q] = await Promise.all([
    arr<A[]>("lidarr", "GET", "artist/lookup", { query: { term } }).catch(() => [] as A[]),
    arr<B[]>("lidarr", "GET", "album/lookup", { query: { term } }).catch(() => [] as B[]),
    queueIds("lidarr", "albumId"),
  ]);
  return [
    ...artists.slice(0, 12).map((a): DiscoverResult => ({
      kind: "artist", foreignId: a.foreignArtistId, title: a.artistName, year: null, overview: a.overview ?? null, image: poster(a.images, ["poster", "fanart", "cover"]), subtitle: a.disambiguation || "Artist",
      status: !a.id ? "not-added" : (a.statistics?.trackFileCount ?? 0) > 0 ? "in-library" : "wanted",
    })),
    ...albums.slice(0, 28).map((b): DiscoverResult => ({
      kind: "album", foreignId: b.foreignAlbumId, title: b.title, year: b.releaseDate ? Number(b.releaseDate.slice(0, 4)) || null : null, overview: b.overview ?? null, image: poster(b.images, ["cover", "poster"]), subtitle: b.artist?.artistName ?? null,
      status: !b.id ? "not-added" : (b.statistics?.trackFileCount ?? 0) > 0 ? "in-library" : q.has(b.id) ? "downloading" : "wanted",
    })),
  ];
}

/** Adds an item (monitored, search on add). Returns the arr's new id. */
export async function getItem(kind: Kind, foreignId: string): Promise<{ arr: string; id: number; already?: boolean }> {
  if (kind === "movie") {
    const d = await defaultsFor("radarr");
    const m = await arr<Record<string, unknown> & { id?: number }>("radarr", "GET", "movie/lookup/tmdb", { query: { tmdbId: foreignId } });
    if (m.id) return { arr: "radarr", id: m.id, already: true };
    const [have] = await arr<{ id: number }[]>("radarr", "GET", "movie", { query: { tmdbId: foreignId } });
    if (have?.id) return { arr: "radarr", id: have.id, already: true };
    const r = await arr<{ id: number }>("radarr", "POST", "movie", { body: { ...m, qualityProfileId: d.profileId, rootFolderPath: d.rootFolder, monitored: true, minimumAvailability: "released", addOptions: { searchForMovie: true } } });
    return { arr: "radarr", id: r.id };
  }
  if (kind === "tv") {
    const d = await defaultsFor("sonarr");
    const [s] = await arr<(Record<string, unknown> & { id?: number })[]>("sonarr", "GET", "series/lookup", { query: { term: `tvdb:${foreignId}` } });
    if (!s) throw new HttpError(404, "not found");
    if (s.id) return { arr: "sonarr", id: s.id, already: true };
    const r = await arr<{ id: number }>("sonarr", "POST", "series", { body: { ...s, qualityProfileId: d.profileId, rootFolderPath: d.rootFolder, monitored: true, seasonFolder: true, addOptions: { monitor: "all", searchForMissingEpisodes: true } } });
    return { arr: "sonarr", id: r.id };
  }
  const d = await defaultsFor("lidarr");
  if (kind === "artist") {
    const [a] = await arr<(Record<string, unknown> & { id?: number })[]>("lidarr", "GET", "artist/lookup", { query: { term: `lidarr:${foreignId}` } });
    if (!a) throw new HttpError(404, "not found");
    if (a.id) return { arr: "lidarr", id: a.id, already: true };
    const r = await arr<{ id: number }>("lidarr", "POST", "artist", { body: { ...a, qualityProfileId: d.profileId, metadataProfileId: d.metadataProfileId, rootFolderPath: d.rootFolder, monitored: true, addOptions: { monitor: "all", searchForMissingAlbums: true } } });
    return { arr: "lidarr", id: r.id };
  }
  const [b] = await arr<(Record<string, unknown> & { id?: number; artist?: Record<string, unknown> })[]>("lidarr", "GET", "album/lookup", { query: { term: `lidarr:${foreignId}` } });
  if (!b) throw new HttpError(404, "not found");
  if (b.id) {
    await arr("lidarr", "PUT", "album/monitor", { body: { albumIds: [b.id], monitored: true } });
    await arr("lidarr", "POST", "command", { body: { name: "AlbumSearch", albumIds: [b.id] } });
    return { arr: "lidarr", id: b.id, already: true };
  }
  const r = await arr<{ id: number }>("lidarr", "POST", "album", {
    body: {
      ...b, monitored: true, addOptions: { searchForNewAlbum: true },
      artist: { ...b.artist, qualityProfileId: d.profileId, metadataProfileId: d.metadataProfileId, rootFolderPath: d.rootFolder, monitored: true, monitorNewItems: "none", addOptions: { monitor: "none", searchForMissingAlbums: false } },
    },
  });
  return { arr: "lidarr", id: r.id };
}
