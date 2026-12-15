import { HttpError, json, route } from "@/lib/api";
import { revokeSession } from "@/lib/session";

export const DELETE = route<{ id: string }>({ auth: "owner" }, ({ params }) => {
  if (!/^[0-9a-f]{64}$/.test(params.id) || !revokeSession(params.id)) throw new HttpError(404, "not found");
  return json({ ok: true });
});
