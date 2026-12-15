import { worker } from "@obelisk/backends";
import { json, route } from "@/lib/api";

/** Unidentified rips waiting for a name. */
export const GET = route({ auth: "any" }, async () => json(await worker("GET", "/review")));
