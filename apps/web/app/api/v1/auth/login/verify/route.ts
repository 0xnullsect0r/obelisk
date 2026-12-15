import { z } from "zod";
import type { AuthenticationResponseJSON } from "@simplewebauthn/server";
import { body, HttpError, route } from "@/lib/api";
import { finishLogin, takeChallenge } from "@/lib/webauthn";
import { startSession } from "@/lib/login";

export const POST = route({ auth: "public", limit: ["auth", 20, 300] }, async ({ req, ip }) => {
  const b = await body(req, z.object({ challengeId: z.string().max(100), response: z.record(z.string(), z.unknown()) }));
  const challenge = takeChallenge(b.challengeId, "login");
  if (!challenge) throw new HttpError(400, "The request expired. Try again.");
  if (!(await finishLogin(challenge, b.response as unknown as AuthenticationResponseJSON))) throw new HttpError(401, "That passkey didn't work.");
  return startSession(req, ip);
});
