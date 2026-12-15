import { z } from "zod";
import { body, HttpError, route } from "@/lib/api";
import { useRecoveryCode } from "@/lib/setup";
import { startSession } from "@/lib/login";

/** Sign in with a single-use recovery code (then add a new passkey in Settings). */
export const POST = route({ auth: "public", limit: ["recovery", 5, 900] }, async ({ req, ip }) => {
  const b = await body(req, z.object({ code: z.string().max(100) }));
  if (!useRecoveryCode(b.code)) throw new HttpError(401, "That recovery code is wrong or already used.");
  return startSession(req, ip, { recovered: true });
});
