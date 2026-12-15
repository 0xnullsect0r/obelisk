import { HttpError, json, route } from "@/lib/api";
import { revokeDevice } from "@/lib/devices";

export const DELETE = route<{ id: string }>({ auth: "owner" }, ({ params }) => {
  if (!revokeDevice(params.id)) throw new HttpError(404, "not found");
  return json({ ok: true });
});
