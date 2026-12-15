import { z } from "zod";
import { body, HttpError, json, route } from "@/lib/api";
import { deletePasskey, passkeyCount, renamePasskey } from "@/lib/webauthn";

type P = { id: string };

export const PATCH = route<P>({ auth: "owner" }, async ({ req, params }) => {
  const b = await body(req, z.object({ name: z.string().min(1).max(60) }));
  if (!renamePasskey(params.id, b.name)) throw new HttpError(404, "not found");
  return json({ ok: true });
});

export const DELETE = route<P>({ auth: "owner" }, ({ params }) => {
  if (passkeyCount() <= 1) throw new HttpError(409, "This is the last passkey. Add another one first.");
  if (!deletePasskey(params.id)) throw new HttpError(404, "not found");
  return json({ ok: true });
});
