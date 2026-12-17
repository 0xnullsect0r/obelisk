// Typed-enough thin clients for every backend. Callers (web gateway, worker) never expose these
// credentials; responses are mapped before they leave the server.
import http from "node:http";
import { call, BackendError, type Endpoint } from "./http.ts";
import { backends } from "./config.ts";

export const OBELISK_VERSION = process.env.OBELISK_VERSION ?? "0.1.0";

// --- Jellyfin -------------------------------------------------------------------------------------
// Jellyfin keeps one token per DeviceId: if web and worker (or a one-off script) signed in with the same id,
// each login revoked the other's token and requests failed with 401 ("library isn't reachable").
const ROLE = process.env.OBELISK_ROLE ?? (process.env.NEXT_RUNTIME ? "web" : "worker");
export const ownerDeviceId = () => `obelisk-${ROLE}-owner`;

export function jellyfinAuthHeader(token?: string, deviceId = "obelisk-server"): string {
  const parts = [`Client="Obelisk"`, `Device="Obelisk"`, `DeviceId="${deviceId}"`, `Version="${OBELISK_VERSION}"`];
  if (token) parts.push(`Token="${token}"`);
  return `MediaBrowser ${parts.join(", ")}`;
}
export function jellyfin(token?: string, deviceId?: string): Endpoint {
  return { service: "jellyfin", baseUrl: backends.jellyfin().url, headers: { authorization: jellyfinAuthHeader(token, deviceId) } };
}
export interface JfAuth { AccessToken: string; User: { Id: string; Name: string; Policy?: { IsAdministrator: boolean } } }
export async function jellyfinLogin(user: string, password: string, deviceId?: string): Promise<JfAuth> {
  return call<JfAuth>(jellyfin(undefined, deviceId), "POST", "/Users/AuthenticateByName", { body: { Username: user, Pw: password } });
}

// Owner session cache (Obelisk plays as the non-admin owner user). Re-login on 401.
let ownerAuth: JfAuth | null = null;
export async function jellyfinOwner(force = false): Promise<JfAuth> {
  if (!ownerAuth || force) {
    const c = backends.jellyfin();
    ownerAuth = await jellyfinLogin(c.ownerUser, c.ownerPassword, ownerDeviceId());
  }
  return ownerAuth;
}
let adminAuth: JfAuth | null = null;
export async function jellyfinAdmin(force = false): Promise<JfAuth> {
  if (!adminAuth || force) {
    const c = backends.jellyfin();
    adminAuth = await jellyfinLogin(c.adminUser, c.adminPassword, `obelisk-${ROLE}-admin`);
  }
  return adminAuth;
}
/** Call Jellyfin as the owner (default) or admin, retrying once on 401 with a fresh login. */
export async function jf<T = unknown>(method: string, path: string, opts: Parameters<typeof call>[3] = {}, as: "owner" | "admin" = "owner"): Promise<T> {
  const get = as === "owner" ? jellyfinOwner : jellyfinAdmin;
  let a = await get();
  try {
    return await call<T>(jellyfin(a.AccessToken), method, path, opts);
  } catch (e) {
    if (e instanceof BackendError && e.status === 401) {
      a = await get(true);
      return call<T>(jellyfin(a.AccessToken), method, path, opts);
    }
    throw e;
  }
}

// --- *arr (Sonarr/Radarr v3 API, Lidarr/Prowlarr v1) ------------------------------------------------
export type ArrName = "sonarr" | "radarr" | "lidarr" | "prowlarr";
const ARR_API: Record<ArrName, string> = { sonarr: "/api/v3", radarr: "/api/v3", lidarr: "/api/v1", prowlarr: "/api/v1" };
export function arrEndpoint(name: ArrName): Endpoint {
  const c = backends[name]();
  return { service: name, baseUrl: c.url + ARR_API[name] + "/", headers: { "x-api-key": c.apiKey }, timeoutMs: 30000 };
}
export function arr<T = unknown>(name: ArrName, method: string, path: string, opts: Parameters<typeof call>[3] = {}): Promise<T> {
  return call<T>(arrEndpoint(name), method, path, opts);
}

// --- Bazarr ---------------------------------------------------------------------------------------
export function bazarr<T = unknown>(method: string, path: string, opts: Parameters<typeof call>[3] = {}): Promise<T> {
  const c = backends.bazarr();
  return call<T>({ service: "bazarr", baseUrl: c.url + "/api/", headers: { "x-api-key": c.apiKey } }, method, path, opts);
}

// --- qBittorrent (cookie session) -----------------------------------------------------------------------
let qbitCookie: string | null = null;
async function qbitLogin(): Promise<string> {
  const c = backends.qbit();
  const res = await call<Response>({ service: "qbittorrent", baseUrl: c.url, headers: { referer: c.url } }, "POST", "/api/v2/auth/login", { form: { username: c.user, password: c.password }, raw: true });
  // qBittorrent ≥5.2 names the cookie QBT_SID_<port>; older releases use SID.
  const m = /((?:QBT_)?SID(?:_\d+)?)=([^;]+)/.exec(res.headers.get("set-cookie") ?? "");
  if (!m) throw new BackendError("qbittorrent", 401, "login refused");
  return (qbitCookie = `${m[1]}=${m[2]}`);
}
export async function qbit<T = unknown>(method: string, path: string, opts: Parameters<typeof call>[3] = {}): Promise<T> {
  const c = backends.qbit();
  const ep = (): Endpoint => ({ service: "qbittorrent", baseUrl: c.url + "/api/v2/", headers: { cookie: qbitCookie ?? "", referer: c.url } });
  if (!qbitCookie) await qbitLogin();
  try {
    return await call<T>(ep(), method, path, opts);
  } catch (e) {
    if (e instanceof BackendError && (e.status === 403 || e.status === 401)) {
      await qbitLogin();
      return call<T>(ep(), method, path, opts);
    }
    throw e;
  }
}

// --- slskd ----------------------------------------------------------------------------------------
export function slskd<T = unknown>(method: string, path: string, opts: Parameters<typeof call>[3] = {}): Promise<T> {
  const c = backends.slskd();
  return call<T>({ service: "slskd", baseUrl: c.url + "/api/v0/", headers: { "x-api-key": c.apiKey } }, method, path, opts);
}

// --- gluetun (only exists while the VPN is on) ----------------------------------------------------------
export function gluetun<T = unknown>(method: string, path: string): Promise<T> {
  const c = backends.gluetun();
  return call<T>({ service: "gluetun", baseUrl: c.url, headers: { "x-api-key": c.apiKey }, timeoutMs: 5000 }, method, path);
}

// --- worker (internal) ---------------------------------------------------------------------------------
export function worker<T = unknown>(method: string, path: string, opts: Parameters<typeof call>[3] = {}): Promise<T> {
  const c = backends.worker();
  return call<T>({ service: "worker", baseUrl: c.url, headers: { authorization: `Bearer ${c.token}` } }, method, path, opts);
}

// --- host agent over the unix socket (worker only) ------------------------------------------------------
export function hostd<T = unknown>(method: "GET" | "POST", path: string, body?: unknown, timeoutMs = 120000): Promise<T> {
  return new Promise((resolve, reject) => {
    const data = body === undefined ? undefined : Buffer.from(JSON.stringify(body));
    const req = http.request({ socketPath: backends.hostdSocket(), path, method, timeout: timeoutMs,
      headers: data ? { "content-type": "application/json", "content-length": data.length } : {} }, (res) => {
      const chunks: Buffer[] = [];
      res.on("data", (c) => chunks.push(c));
      res.on("end", () => {
        const text = Buffer.concat(chunks).toString();
        let j: unknown;
        try { j = JSON.parse(text); } catch { j = { raw: text }; }
        if ((res.statusCode ?? 500) >= 400) reject(new BackendError("hostd", res.statusCode ?? 500, (j as { error?: string }).error ?? text.slice(0, 200)));
        else resolve(j as T);
      });
    });
    req.on("timeout", () => req.destroy(new BackendError("hostd", 0, "timeout")));
    req.on("error", (e) => reject(e instanceof BackendError ? e : new BackendError("hostd", 0, "unreachable")));
    if (data) req.write(data);
    req.end();
  });
}
