import { z } from "zod";
import type { RegistrationResponseJSON } from "@simplewebauthn/server";
import { body, HttpError, json, route } from "@/lib/api";
import { finishRegistration, listPasskeys, takeChallenge } from "@/lib/webauthn";

export const GET = route({ auth: "owner" }, () =>
  json({ items: listPasskeys().map((p) => ({ id: p.id, name: p.name, createdAt: p.created_at, lastUsedAt: p.last_used_at })) }),
);

/** Adds another passkey (options from POST /auth/passkeys/options). */
export const POST = route({ auth: "owner", limit: ["auth", 10, 300] }, async ({ req }) => {
  const b = await body(req, z.object({ challengeId: z.string().max(100), response: z.record(z.string(), z.unknown()), name: z.string().max(60).default("Passkey") }));
  const challenge = takeChallenge(b.challengeId, "register");
  if (!challenge) throw new HttpError(400, "The request expired. Start again.");
  const r = await finishRegistration(challenge, b.response as unknown as RegistrationResponseJSON, b.name);
  if ("error" in r) return json({ error: r.error }, 400);
  return json({ id: r.id }, 201);
});
