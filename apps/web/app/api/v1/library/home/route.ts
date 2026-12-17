import { json, route } from "@/lib/api";
import { FIELDS, jf, mapItem, ownerId, type JfItem, type Page } from "@/lib/jellyfin";

/** Home rows: continue watching, next up, recently added movies / shows / music. */
export const GET = route({ auth: "any" }, async () => {
  const userId = await ownerId();
  const q = { userId, Fields: FIELDS, EnableImageTypes: "Primary,Backdrop,Thumb", ImageTypeLimit: 1 };
  const latest = (types: string) => jf<JfItem[]>("GET", "/Items/Latest", { query: { ...q, IncludeItemTypes: types, Limit: 16, GroupItems: true } });
  const [resume, nextUp, movies, shows, music] = await Promise.all([
    jf<Page>("GET", "/UserItems/Resume", { query: { ...q, Limit: 12, MediaTypes: "Video" } }),
    jf<Page>("GET", "/Shows/NextUp", { query: { ...q, Limit: 12 } }),
    latest("Movie"),
    latest("Episode"),
    latest("MusicAlbum"),
  ]);
  return json({
    resume: (resume.Items ?? []).map(mapItem),
    // Jellyfin's Next Up includes the episode you are halfway through; that one is already under Continue watching.
    nextUp: (nextUp.Items ?? []).filter((i) => !(resume.Items ?? []).some((r) => r.Id === i.Id)).map(mapItem),
    latest: { movies: movies.map(mapItem), shows: shows.map(mapItem), music: music.map(mapItem) },
  });
});
