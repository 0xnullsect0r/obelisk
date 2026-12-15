import { worker } from "@obelisk/backends";
import { json, route } from "@/lib/api";

export const GET = route({ auth: "any" }, async () => json(await worker("GET", "/discs/history")));
