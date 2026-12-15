import { json, route } from "@/lib/api";
import { loginOptions } from "@/lib/webauthn";

export const POST = route({ auth: "public", limit: ["auth", 20, 300] }, async () => json(await loginOptions()));
