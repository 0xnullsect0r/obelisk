// Internal HTTP API for obelisk-web (bearer OBELISK_INTERNAL_TOKEN), backend webhooks (HMAC path token),
// and the disc agent (udev hook, published on 127.0.0.1:8099 only).
import http from "node:http";
import { hostd, openDb, backends, slskd, OBELISK_VERSION } from "@obelisk/backends";
import { downloads, vpnState, downloadAction } from "./downloads.ts";
import * as discs from "./discs.ts";
import { subscribe } from "./events.ts";
import { enqueueOffline, offlineJob } from "./offline.ts";
import { provision } from "./provision.ts";
import { checkUpdates, lastUpdates } from "./updates.ts";
import { env, hookToken, log, safeEqual } from "./util.ts";

type Handler = (m: RegExpMatchArray, body: any, req: http.IncomingMessage, res: http.ServerResponse) => Promise<unknown>;
const routes: [string, RegExp, Handler][] = [];
const route = (method: string, re: RegExp, h: Handler) => routes.push([method, re, h]);

class HttpError extends Error { status: number; constructor(status: number, msg: string) { super(msg); this.status = status; } }

async function readBody(req: http.IncomingMessage): Promise<any> {
  const chunks: Buffer[] = []; let n = 0;
  for await (const c of req) { n += c.length; if (n > 1_000_000) throw new HttpError(413, "too large"); chunks.push(c); }
  if (!n) return {};
  try { return JSON.parse(Buffer.concat(chunks).toString()); } catch { throw new HttpError(400, "bad json"); }
}
const send = (res: http.ServerResponse, status: number, body: unknown) => {
  const b = JSON.stringify(body ?? {});
  res.writeHead(status, { "content-type": "application/json", "content-length": Buffer.byteLength(b) }); res.end(b);
};

// --- internal API -----------------------------------------------------------------------------------
route("GET", /^\/status$/, async () => {
  const [h, vpn, sl] = await Promise.all([hostd<any>("GET", "/status").catch((e) => ({ error: e.message })), vpnState(),
    slskd<{ state?: string; isLoggedIn?: boolean }>("GET", "server").catch(() => null)]);
  const steps = openDb().prepare("SELECT step, status, detail, changed, at FROM provision_steps ORDER BY rowid").all();
  return { provision: steps, services: h.containers ?? [], disks: h.disks ?? {}, snapraid: h.snapraid ?? {}, backups: h.backups ?? {}, vpn, soulseek: sl ? { loggedIn: !!sl.isLoggedIn, state: sl.state ?? null } : null, updates: lastUpdates(), version: OBELISK_VERSION };
});
route("GET", /^\/downloads$/, async () => ({ items: await downloads(), vpn: await vpnState() }));
route("POST", /^\/downloads\/(qbit|slskd|radarr|sonarr|lidarr)\/([^/]+)\/(pause|resume|remove|retry)$/, async (m) => { await downloadAction(m[1], decodeURIComponent(m[2]), m[3]); return { ok: true }; });
route("POST", /^\/vpn$/, async (_m, b) => {
  if (typeof b.on !== "boolean") throw new HttpError(400, "on must be boolean");
  if (b.on && !backends.protonvpnConfigured()) throw new HttpError(409, "ProtonVPN key not configured");
  await hostd("POST", "/vpn", { on: b.on }, 900_000);
  return vpnState(true);
});
route("GET", /^\/discs$/, async () => ({ drives: discs.drives(), autoArchive: discs.autoArchive() }));
route("PUT", /^\/discs\/auto-archive$/, async (_m, b) => { if (typeof b.on !== "boolean") throw new HttpError(400, "on"); discs.setAutoArchive(b.on); return { autoArchive: b.on }; });
route("POST", /^\/discs\/(drive\d)\/import$/, async (m) => { await discs.importDisc(m[1]); return { ok: true }; });
route("POST", /^\/discs\/(drive\d)\/eject$/, async (m) => { await discs.ejectDisc(m[1]); return { ok: true }; });
route("GET", /^\/discs\/(drive\d)\/log(\?.*)?$/, async (m) => ({ lines: discs.armLogTail(m[1], Math.min(1000, Number(new URLSearchParams(m[2]?.slice(1)).get("lines") ?? 200))) }));
route("GET", /^\/discs\/history$/, async () => ({ items: discs.history() }));
route("GET", /^\/review$/, async () => ({ items: discs.reviewItems() }));
route("POST", /^\/review\/(\d+)$/, async (m, b) => { await discs.resolveReview(Number(m[1]), b); return { ok: true }; });
route("GET", /^\/smart$/, async () => hostd("GET", "/smart"));
route("GET", /^\/backups$/, async () => ({ scheduled: ((await hostd<{ backups?: unknown }>("GET", "/status").catch(() => ({}))) as { backups?: unknown }).backups ?? {}, runs: openDb().prepare("SELECT id, status, input, error, created_at AS createdAt, finished_at AS finishedAt FROM jobs WHERE kind = 'backup' ORDER BY id DESC LIMIT 20").all() }));
route("POST", /^\/backups\/run$/, async (_m, b) => {
  const kind = b.kind === "weekly" ? "weekly" : "nightly";
  const db = openDb();
  const id = Number(db.prepare("INSERT INTO jobs (kind, status, input, created_at, started_at) VALUES ('backup', 'running', ?, ?, ?)").run(kind, Date.now(), Date.now()).lastInsertRowid);
  hostd("POST", "/backup", { kind }, 7_200_000)
    .then(() => db.prepare("UPDATE jobs SET status='done', finished_at=? WHERE id=?").run(Date.now(), id))
    .catch((e) => db.prepare("UPDATE jobs SET status='failed', error=?, finished_at=? WHERE id=?").run(String(e.message).slice(0, 300), Date.now(), id));
  return { id };
});
route("POST", /^\/updates\/check$/, async () => ({ updates: await checkUpdates() }));
route("POST", /^\/provision\/run$/, async () => ({ steps: await provision() }));
route("POST", /^\/offline$/, async (_m, b) => { try { return { jobId: enqueueOffline(String(b.itemId), String(b.profile)) }; } catch (e) { throw new HttpError(400, (e as Error).message); } });
route("GET", /^\/offline\/(\d+)$/, async (m) => { const j = offlineJob(Number(m[1])); if (!j) throw new HttpError(404, "not found"); return j; });

// --- webhooks from backends ------------------------------------------------------------------------------
async function hook(name: string, body: any) {
  const ev = String(body?.eventType ?? body?.type ?? "");
  if (name === "arm") { await discs.pollArm(); return; }
  if (/Download|Import|Upgrade|Rename/i.test(ev) || name === "arm") {
    if (name === "lidarr") {
      const dirs = new Set<string>((body?.trackFiles ?? []).map((t: { path: string }) => t.path.replace(/\/[^/]+$/, "")));
      for (const d of dirs) await hostd("POST", "/beets/import", { path: d, inPlace: true }, 3_600_000).catch((e) => log("beets", (e as Error).message));
    }
    await discs.refreshLibrary(`${name}:${ev}`);
  }
}

export function startServers() {
  const token = env("OBELISK_INTERNAL_TOKEN");
  const api = http.createServer(async (req, res) => {
    const url = req.url ?? "/";
    try {
      const hm = /^\/hooks\/(radarr|sonarr|lidarr|arm)\/([a-f0-9]{32})$/.exec(url);
      if (hm && req.method === "POST") {
        if (!safeEqual(hm[2], hookToken(hm[1]))) return send(res, 404, { error: "not found" });
        const body = await readBody(req);
        void hook(hm[1], body).catch((e) => log("hook", hm[1], e.message));
        return send(res, 200, { ok: true });
      }
      if (url === "/healthz") return send(res, 200, { ok: true });
      const auth = req.headers.authorization ?? "";
      if (!token || !safeEqual(auth, `Bearer ${token}`)) return send(res, 401, { error: "unauthorized" });
      if (url === "/events" && req.method === "GET") {
        return subscribe(res, async () => [["discs", { drives: discs.drives(), autoArchive: discs.autoArchive() }], ["downloads", { items: await downloads(), vpn: await vpnState() }]]);
      }
      for (const [method, re, h] of routes) {
        const m = url.match(re);
        if (m && req.method === method) {
          const body = method === "GET" ? {} : await readBody(req);
          return send(res, 200, await h(m, body, req, res));
        }
      }
      send(res, 404, { error: "not found" });
    } catch (e) {
      const status = e instanceof HttpError ? e.status : (e as { status?: number }).status && (e as { status: number }).status >= 400 && (e as { status: number }).status < 500 ? 502 : 500;
      if (status >= 500) log("api error", req.method, url, (e as Error).message);
      send(res, status, { error: (e as Error).message.slice(0, 300) });
    }
  });
  api.listen(8090, "0.0.0.0", () => log("worker api on :8090"));

  const agent = http.createServer(async (req, res) => {
    try {
      if (!token || !safeEqual(req.headers.authorization ?? "", `Bearer ${token}`)) return send(res, 401, { error: "unauthorized" });
      if (req.method === "POST" && req.url === "/disc/event") {
        const b = await readBody(req);
        if (typeof b.dev !== "string" || !/^sr\d+$/.test(b.dev)) return send(res, 400, { error: "bad dev" });
        void discs.onDiscEvent(b).catch((e) => log("disc event", (e as Error).message));
        return send(res, 200, { ok: true });
      }
      send(res, 404, { error: "not found" });
    } catch (e) { send(res, 500, { error: (e as Error).message }); }
  });
  agent.listen(8099, "0.0.0.0", () => log("disc agent on :8099"));
}
