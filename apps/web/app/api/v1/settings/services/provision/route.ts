import { worker } from "@obelisk/backends";
import { json, route } from "@/lib/api";

export const POST = route({ auth: "owner" }, async () => json(await worker("POST", "/provision/run", { timeoutMs: 600000 })));
