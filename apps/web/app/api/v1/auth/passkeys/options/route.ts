import { json, route } from "@/lib/api";
import { registrationOptions } from "@/lib/webauthn";

export const POST = route({ auth: "owner", limit: ["auth", 10, 300] }, async () => json(await registrationOptions("register")));
