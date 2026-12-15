import { json, route } from "@/lib/api";
import { setupOpen } from "@/lib/setup";
import { passkeyCount } from "@/lib/webauthn";

/** Who am I (public): signed in as owner/device, and whether first-run setup is still open. */
export const GET = route({ auth: "public" }, ({ who }) =>
  json({ signedIn: !!who, kind: who?.kind ?? null, setupOpen: setupOpen(), hasPasskeys: passkeyCount() > 0 }),
);
