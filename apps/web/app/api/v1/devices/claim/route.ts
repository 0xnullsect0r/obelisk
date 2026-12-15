import { z } from "zod";
import { body, HttpError, json, nocache, route } from "@/lib/api";
import { claimPairingCode } from "@/lib/devices";

/** Public (the app calls it), rate-limited: trades a pairing code for a device token. */
export const POST = route({ auth: "public", noCsrf: true, limit: ["claim", 10, 600] }, async ({ req }) => {
  const b = await body(req, z.object({ code: z.string().min(4).max(20), name: z.string().max(80).default("Device"), platform: z.string().max(40).default("android") }));
  const r = claimPairingCode(b.code, b.name, b.platform);
  if (!r) throw new HttpError(401, "That code is wrong, used or expired.");
  return json(r, { status: 201, headers: nocache });
});
