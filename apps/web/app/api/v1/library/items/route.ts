import { HttpError, json, route } from "@/lib/api";
import { FIELDS, items, jf, KIND_TYPES, ownerId, page, SORTS, type Page } from "@/lib/jellyfin";

/** Browse: type=movies|shows|artists|albums|tracks|playlists|…, parentId, sort, q, start, limit. */
export const GET = route({ auth: "any" }, async ({ req }) => {
  const sp = req.nextUrl.searchParams;
  const type = sp.get("type") ?? "";
  const [sortBy, sortOrder] = SORTS[sp.get("sort") ?? "name"] ?? SORTS.name;
  const start = Math.max(0, Number(sp.get("start")) || 0);
  const limit = Math.min(200, Math.max(1, Number(sp.get("limit")) || 60));
  const q = sp.get("q")?.slice(0, 100) || undefined;
  const parentId = sp.get("parentId") || undefined;
  if (parentId && !/^[0-9a-f-]{32,36}$/i.test(parentId)) throw new HttpError(400, "bad parentId");
  const common = { SortBy: sortBy, SortOrder: sortOrder, StartIndex: start, Limit: limit, SearchTerm: q };
  if (type === "artists") {
    const userId = await ownerId();
    return json(page(await jf<Page>("GET", "/Artists/AlbumArtists", { query: { userId, Fields: FIELDS, EnableImageTypes: "Primary,Backdrop", ImageTypeLimit: 1, ...common, SortBy: "SortName", SortOrder: "Ascending" } })));
  }
  if (type && !KIND_TYPES[type]) throw new HttpError(400, "unknown type");
  return json(await items({ ...common, ParentId: parentId, IncludeItemTypes: type ? KIND_TYPES[type] : undefined, Recursive: !parentId || !!type }));
});
