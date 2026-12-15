import { json, route } from "@/lib/api";
import { items } from "@/lib/jellyfin";

export const GET = route({ auth: "any" }, async ({ req }) => {
  const q = (req.nextUrl.searchParams.get("q") ?? "").trim().slice(0, 100);
  if (!q) return json({ items: [], total: 0 });
  return json(await items({ SearchTerm: q, Recursive: true, IncludeItemTypes: "Movie,Series,Episode,MusicArtist,MusicAlbum,Audio,Playlist", Limit: 60 }));
});
