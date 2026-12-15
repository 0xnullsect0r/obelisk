import { worker } from "@obelisk/backends";
import { HttpError, json, route } from "@/lib/api";

const SOURCES = new Set(["qbit", "slskd", "sonarr", "radarr", "lidarr"]);
const ACTIONS = new Set(["pause", "resume", "remove", "retry"]);

export const POST = route<{ source: string; id: string; action: string }>({ auth: "any" }, async ({ params }) => {
  if (!SOURCES.has(params.source) || !ACTIONS.has(params.action) || !/^[\w.:-]{1,128}$/.test(params.id)) throw new HttpError(400, "bad action");
  // qBittorrent treats "all" (and "|"-lists) as every torrent: only a single info-hash is accepted.
  if (params.source === "qbit" && !/^[a-f0-9]{40}([a-f0-9]{24})?$/i.test(params.id)) throw new HttpError(400, "bad torrent id");
  return json((await worker("POST", `/downloads/${params.source}/${encodeURIComponent(params.id)}/${params.action}`)) ?? { ok: true });
});
