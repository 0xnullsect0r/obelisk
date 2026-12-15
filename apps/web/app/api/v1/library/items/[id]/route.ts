import { HttpError, json, route } from "@/lib/api";
import { FIELDS, jf, mapDetail, ownerId, type JfItem } from "@/lib/jellyfin";

export const GET = route<{ id: string }>({ auth: "any" }, async ({ params }) => {
  if (!/^[0-9a-f-]{32,36}$/i.test(params.id)) throw new HttpError(400, "bad id");
  const userId = await ownerId();
  const i = await jf<JfItem>("GET", `/Items/${params.id}`, { query: { userId, Fields: `${FIELDS},MediaSources,MediaStreams,People` } });
  return json(mapDetail(i));
});
