import { arr } from "@obelisk/backends";
import { HttpError, json, route } from "@/lib/api";

export const DELETE = route<{ id: string }>({ auth: "owner" }, async ({ params }) => {
  if (!/^\d{1,9}$/.test(params.id)) throw new HttpError(400, "bad id");
  await arr("prowlarr", "DELETE", `indexer/${params.id}`);
  return json({ ok: true });
});
