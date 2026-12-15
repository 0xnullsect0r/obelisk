import { HttpError, json, route } from "@/lib/api";
import { FIELDS, items, jf, ownerId, page, type JfItem, type Page } from "@/lib/jellyfin";

/** Children by kind: series → seasons, season → episodes, artist → albums, album/playlist → tracks. */
export const GET = route<{ id: string }>({ auth: "any" }, async ({ params }) => {
  if (!/^[0-9a-f-]{32,36}$/i.test(params.id)) throw new HttpError(400, "bad id");
  const userId = await ownerId();
  const parent = await jf<JfItem>("GET", `/Items/${params.id}`, { query: { userId } });
  const q = { userId, Fields: FIELDS, EnableImageTypes: "Primary,Backdrop,Thumb", ImageTypeLimit: 1 };
  switch (parent.Type) {
    case "Series":
      return json(page(await jf<Page>("GET", `/Shows/${parent.Id}/Seasons`, { query: q })));
    case "Season":
      return json(page(await jf<Page>("GET", `/Shows/${parent.SeriesId}/Episodes`, { query: { ...q, seasonId: parent.Id } })));
    case "MusicArtist":
      return json(await items({ ArtistIds: parent.Id, IncludeItemTypes: "MusicAlbum", Recursive: true, SortBy: "ProductionYear,SortName", SortOrder: "Descending" }));
    case "MusicAlbum":
      return json(await items({ ParentId: parent.Id, SortBy: "ParentIndexNumber,IndexNumber,SortName", SortOrder: "Ascending" }));
    case "Playlist":
      return json(page(await jf<Page>("GET", `/Playlists/${parent.Id}/Items`, { query: q })));
    default:
      return json(await items({ ParentId: parent.Id, SortBy: "SortName", SortOrder: "Ascending" }));
  }
});
