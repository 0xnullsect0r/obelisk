import { z } from "zod";
import { body, HttpError, json, route } from "@/lib/api";
import { checkSetupToken } from "@/lib/setup";
import { registrationOptions } from "@/lib/webauthn";

/** First-run: registration options for the first passkey, behind the setup token. */
export const POST = route({ auth: "public", limit: ["auth", 10, 300] }, async ({ req }) => {
  const b = await body(req, z.object({ token: z.string().max(200) }));
  if (!checkSetupToken(b.token)) throw new HttpError(403, "Setup is closed or the token is wrong or expired.");
  return json(await registrationOptions("setup"));
});
