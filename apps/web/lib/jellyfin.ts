import "server-only";
import { jf, jellyfinOwner } from "@obelisk/backends";

/** Library reads as the Jellyfin owner user, mapped to Obelisk's own JSON (docs/api.yaml, LibraryItem). */
export const ownerId = async () => (await jellyfinOwner()).User.Id;

export const FIELDS = "Overview,Genres,DateCreated,ProductionYear,PremiereDate,ChildCount,RecursiveItemCount,ParentId,Path,MediaSourceCount,ProviderIds";
const TYPE_MAP: Record<string, string> = {
  Movie: "movie", Series: "series", Season: "season", Episode: "episode", MusicArtist: "artist", MusicAlbum: "album",
  Audio: "track", Playlist: "playlist", BoxSet: "collection", Folder: "folder", CollectionFolder: "library", Video: "video", MusicVideo: "video",
};

export interface JfItem {
  Id: string; Name: string; Type: string; ProductionYear?: number; Overview?: string; RunTimeTicks?: number; ParentId?: string;
  SeriesId?: string; SeriesName?: string; SeasonId?: string; ParentIndexNumber?: number; IndexNumber?: number; AlbumId?: string; Album?: string;
  AlbumArtist?: string; ArtistItems?: { Id: string; Name: string }[]; AlbumArtists?: { Id: string; Name: string }[];
  ImageTags?: Record<string, string>; BackdropImageTags?: string[]; ParentBackdropItemId?: string; ParentBackdropImageTags?: string[];
  SeriesPrimaryImageTag?: string; AlbumPrimaryImageTag?: string; ParentThumbItemId?: string; ParentThumbImageTag?: string;
  UserData?: { PlaybackPositionTicks?: number; Played?: boolean; PlayedPercentage?: number; IsFavorite?: boolean; UnplayedItemCount?: number };
  ChildCount?: number; RecursiveItemCount?: number; Genres?: string[]; CommunityRating?: number; OfficialRating?: string; IsFolder?: boolean;
  CollectionType?: string; DateCreated?: string; PremiereDate?: string;
  MediaSources?: JfMediaSource[]; MediaStreams?: JfStream[]; People?: { Name: string; Role?: string; Type?: string }[];
}
export interface JfStream {
  Index: number; Type: "Video" | "Audio" | "Subtitle" | string; Codec?: string; Language?: string; DisplayTitle?: string; Title?: string;
  IsDefault?: boolean; IsForced?: boolean; IsExternal?: boolean; Channels?: number; Width?: number; Height?: number; IsTextSubtitleStream?: boolean;
  DeliveryMethod?: string; DeliveryUrl?: string;
}
export interface JfMediaSource {
  Id: string; Container?: string; Size?: number; Bitrate?: number; ETag?: string; SupportsDirectPlay?: boolean; SupportsDirectStream?: boolean;
  SupportsTranscoding?: boolean; TranscodingUrl?: string; TranscodingSubProtocol?: string; MediaStreams?: JfStream[];
  DefaultAudioStreamIndex?: number; DefaultSubtitleStreamIndex?: number; RunTimeTicks?: number;
}

const TICKS = 10_000_000;
export const ticksToSec = (t?: number) => (t ? Math.round(t / TICKS) : 0);

export function imageUrl(id: string | undefined, type: string, tag: string | undefined): string | null {
  return id && tag ? `/api/v1/library/images/${id}/${type}?tag=${encodeURIComponent(tag)}` : null;
}

export function mapItem(i: JfItem) {
  const primary =
    imageUrl(i.Id, "Primary", i.ImageTags?.Primary) ??
    imageUrl(i.AlbumId, "Primary", i.AlbumPrimaryImageTag) ??
    imageUrl(i.SeriesId, "Primary", i.SeriesPrimaryImageTag);
  const backdrop =
    imageUrl(i.Id, "Backdrop", i.BackdropImageTags?.[0]) ??
    imageUrl(i.ParentBackdropItemId, "Backdrop", i.ParentBackdropImageTags?.[0]) ??
    imageUrl(i.Id, "Thumb", i.ImageTags?.Thumb) ??
    imageUrl(i.ParentThumbItemId, "Thumb", i.ParentThumbImageTag);
  const u = i.UserData;
  return {
    id: i.Id,
    type: TYPE_MAP[i.Type] ?? i.Type.toLowerCase(),
    name: i.Name,
    year: i.ProductionYear ?? null,
    overview: i.Overview ?? null,
    runtimeSec: ticksToSec(i.RunTimeTicks) || null,
    parentId: i.ParentId ?? null,
    seriesId: i.SeriesId ?? null,
    seriesName: i.SeriesName ?? null,
    seasonId: i.SeasonId ?? null,
    seasonNumber: i.Type === "Episode" ? (i.ParentIndexNumber ?? null) : i.Type === "Season" ? (i.IndexNumber ?? null) : null,
    episodeNumber: i.Type === "Episode" ? (i.IndexNumber ?? null) : null,
    trackNumber: i.Type === "Audio" ? (i.IndexNumber ?? null) : null,
    discNumber: i.Type === "Audio" ? (i.ParentIndexNumber ?? null) : null,
    albumId: i.AlbumId ?? null,
    album: i.Album ?? null,
    artists: (i.ArtistItems?.length ? i.ArtistItems : (i.AlbumArtists ?? [])).map((a) => ({ id: a.Id, name: a.Name })),
    albumArtist: i.AlbumArtist ?? null,
    image: primary,
    backdrop,
    userData: {
      positionSec: ticksToSec(u?.PlaybackPositionTicks),
      played: !!u?.Played,
      percent: u?.PlayedPercentage ?? null,
      favorite: !!u?.IsFavorite,
      unplayed: u?.UnplayedItemCount ?? null,
    },
    childCount: i.ChildCount ?? i.RecursiveItemCount ?? null,
    genres: i.Genres ?? [],
    rating: i.CommunityRating ?? null,
    officialRating: i.OfficialRating ?? null,
    isFolder: !!i.IsFolder,
    addedAt: i.DateCreated ?? null,
  };
}
export type LibraryItem = ReturnType<typeof mapItem>;

export function mapStreams(streams: JfStream[] = []) {
  const s = (x: JfStream) => ({ index: x.Index, title: x.DisplayTitle ?? x.Title ?? x.Language ?? `Track ${x.Index}`, language: x.Language ?? null, codec: x.Codec ?? null, default: !!x.IsDefault });
  return {
    video: streams.filter((x) => x.Type === "Video").map((x) => ({ ...s(x), width: x.Width ?? null, height: x.Height ?? null })),
    audio: streams.filter((x) => x.Type === "Audio").map((x) => ({ ...s(x), channels: x.Channels ?? null })),
    subtitle: streams.filter((x) => x.Type === "Subtitle").map((x) => ({ ...s(x), forced: !!x.IsForced, external: !!x.IsExternal, text: x.IsTextSubtitleStream !== false })),
  };
}

export function mapDetail(i: JfItem) {
  const ms = i.MediaSources?.[0];
  return {
    ...mapItem(i),
    mediaSourceId: ms?.Id ?? null,
    container: ms?.Container ?? null,
    sizeBytes: ms?.Size ?? null,
    streams: mapStreams(ms?.MediaStreams ?? i.MediaStreams),
    people: (i.People ?? []).slice(0, 12).map((p) => ({ name: p.Name, role: p.Role ?? null, kind: p.Type ?? null })),
  };
}

export const KIND_TYPES: Record<string, string> = {
  movies: "Movie", shows: "Series", seasons: "Season", episodes: "Episode", albums: "MusicAlbum", tracks: "Audio", playlists: "Playlist", collections: "BoxSet",
};
export const SORTS: Record<string, [string, string]> = {
  name: ["SortName", "Ascending"],
  added: ["DateCreated,SortName", "Descending"],
  year: ["ProductionYear,PremiereDate,SortName", "Descending"],
  played: ["DatePlayed,SortName", "Descending"],
  random: ["Random", "Ascending"],
};

export interface Page { Items: JfItem[]; TotalRecordCount?: number }
export const page = (p: Page) => ({ items: (p.Items ?? []).map(mapItem), total: p.TotalRecordCount ?? p.Items?.length ?? 0 });

/** GET /Items as the owner. */
export async function items(query: Record<string, string | number | boolean | undefined>) {
  const userId = await ownerId();
  return page(await jf<Page>("GET", "/Items", { query: { userId, Fields: FIELDS, EnableImageTypes: "Primary,Backdrop,Thumb", ImageTypeLimit: 1, ...query } }));
}

export { jf };
