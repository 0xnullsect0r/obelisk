import { worker } from "@obelisk/backends";
import { json, route } from "@/lib/api";

/** The merged queue (arrs + qBittorrent + slskd) and the VPN state, from the worker. */
export const GET = route({ auth: "any" }, async () => json(await worker("GET", "/downloads")));
