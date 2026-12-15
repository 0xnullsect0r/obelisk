import { z } from "zod";
import type { RegistrationResponseJSON } from "@simplewebauthn/server";
import { body, HttpError, json, route } from "@/lib/api";
import { checkSetupToken } from "@/lib/setup";
import { finishRegistration, takeChallenge } from "@/lib/webauthn";
import { startSession } from "@/lib/login";

export const POST = route({ auth: "public", limit: ["auth", 10, 300] }, async ({ req, ip }) => {
  const b = await body(req, z.object({ token: z.string().max(200), challengeId: z.string().max(100), response: z.record(z.string(), z.unknown()), name: z.string().max(60).default("First passkey") }));
  if (!checkSetupToken(b.token)) throw new HttpError(403, "Setup is closed or the token is wrong or expired.");
  const challenge = takeChallenge(b.challengeId, "setup");
  if (!challenge) throw new HttpError(400, "The request expired. Start again.");
  const r = await finishRegistration(challenge, b.response as unknown as RegistrationResponseJSON, b.name);
  if ("error" in r) return json({ error: r.error }, 400);
  return startSession(req, ip, { passkeyId: r.id });
});
