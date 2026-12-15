import { HttpError, json, route } from "@/lib/api";
import { search } from "@/lib/arr";

export const GET = route({ auth: "any" }, async ({ req }) => {
  const sp = req.nextUrl.searchParams;
  const q = (sp.get("q") ?? "").trim().slice(0, 120);
  const kind = sp.get("kind") ?? "movie";
  if (kind !== "movie" && kind !== "tv" && kind !== "music") throw new HttpError(400, "kind must be movie, tv or music");
  if (!q) return json({ items: [] });
  return json({ items: await search(kind, q) });
});
