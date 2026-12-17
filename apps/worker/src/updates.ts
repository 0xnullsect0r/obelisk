// Image update check (PLAN §14: pinned tags, updated deliberately). Twice a day the worker asks each image's
// registry for its tags and records the newest version-shaped tag that is newer than the pinned one. Nothing is
// pulled or changed; Settings → Services shows "update available" and the RUNBOOK says how to apply it.
import { hostd, getSetting, setSetting } from "@obelisk/backends";
import { log } from "./util.ts";

export interface UpdateInfo { image: string; current: string; latest: string | null; checkedAt: number; error?: string }

/** "lscr.io/linuxserver/sonarr:4.0.20.3014-ls9" → registry API host, repository path, tag. */
export function parseImage(ref: string): { registry: string; repo: string; tag: string } | null {
  const at = ref.indexOf("@");
  const noDigest = at >= 0 ? ref.slice(0, at) : ref;
  const colon = noDigest.lastIndexOf(":");
  if (colon < 0 || noDigest.slice(colon).includes("/")) return null;
  const name = noDigest.slice(0, colon), tag = noDigest.slice(colon + 1);
  const parts = name.split("/");
  let registry = "registry-1.docker.io", repo = name;
  if (parts.length > 1 && /[.:]/.test(parts[0])) { registry = parts[0]; repo = parts.slice(1).join("/"); }
  else if (parts.length === 1) repo = `library/${name}`;
  if (registry === "lscr.io") registry = "ghcr.io";          // lscr.io is a redirector for GHCR
  if (registry === "docker.io") registry = "registry-1.docker.io";
  return { registry, repo, tag };
}

/** Version-ish key: leading "v" dropped, numeric runs compared numerically. "nightly-" prefixes are kept as part of the shape. */
const SHAPE = (t: string) => t.replace(/^v/, "").replace(/\d+/g, "#");
function cmp(a: string, b: string): number {
  const na = a.replace(/^v/, "").match(/\d+/g)?.map(Number) ?? [], nb = b.replace(/^v/, "").match(/\d+/g)?.map(Number) ?? [];
  for (let i = 0; i < Math.max(na.length, nb.length); i++) { const d = (na[i] ?? -1) - (nb[i] ?? -1); if (d) return d; }
  return 0;
}
/** The newest tag with the same shape as `current` (so 4.0.20.3014-ls9 only competes with N.N.N.N-lsN), if newer. */
export function newestTag(current: string, tags: string[]): string | null {
  if (!/\d/.test(current) || /^(latest|nightly|stable|dev|lts)$/.test(current)) return null;
  const shape = SHAPE(current);
  const same = tags.filter((t) => SHAPE(t) === shape && !/(develop|nightly|beta|rc|alpha)/i.test(t) === !/(develop|nightly|beta|rc|alpha)/i.test(current));
  // linuxserver's "-lsN" is a packaging build counter (it has been reset in the past): only an app-version bump counts.
  const app = (t: string) => t.replace(/-ls\d+$/, "");
  const best = same.sort((a, b) => cmp(app(a), app(b)) || cmp(a, b)).pop();
  return best && cmp(app(best), app(current)) > 0 ? best : null;
}

async function registryToken(registry: string, repo: string, www: string | null): Promise<string | null> {
  const realm = /realm="([^"]+)"/.exec(www ?? "")?.[1];
  const service = /service="([^"]+)"/.exec(www ?? "")?.[1];
  if (!realm) return null;
  const u = new URL(realm);
  if (service) u.searchParams.set("service", service);
  u.searchParams.set("scope", `repository:${repo}:pull`);
  const r = await fetch(u, { signal: AbortSignal.timeout(15000) });
  const j = (await r.json()) as { token?: string; access_token?: string };
  return j.token ?? j.access_token ?? null;
}

async function listTags(registry: string, repo: string): Promise<string[]> {
  const tags: string[] = [];
  let url: string | null = `https://${registry}/v2/${repo}/tags/list?n=1000`;
  let token: string | null = null;
  for (let page = 0; url && page < 30; page++) {
    let r: Response = await fetch(url, { headers: token ? { authorization: `Bearer ${token}` } : {}, signal: AbortSignal.timeout(20000) });
    if (r.status === 401 && !token) {
      token = await registryToken(registry, repo, r.headers.get("www-authenticate"));
      r = await fetch(url, { headers: token ? { authorization: `Bearer ${token}` } : {}, signal: AbortSignal.timeout(20000) });
    }
    if (!r.ok) throw new Error(`${registry} ${r.status}`);
    tags.push(...(((await r.json()) as { tags?: string[] }).tags ?? []));
    const next = /<([^>]+)>;\s*rel="next"/.exec(r.headers.get("link") ?? "")?.[1];
    url = next ? new URL(next, `https://${registry}`).toString() : null;
  }
  return tags;
}

export async function checkUpdates(): Promise<UpdateInfo[]> {
  const st = await hostd<{ containers: { Image?: string }[] }>("GET", "/status");
  const images = [...new Set(st.containers.map((c) => c.Image).filter((x): x is string => !!x))];
  const out: UpdateInfo[] = [];
  for (const image of images) {
    const p = parseImage(image);
    if (!p) continue;
    try {
      out.push({ image, current: p.tag, latest: newestTag(p.tag, await listTags(p.registry, p.repo)), checkedAt: Date.now() });
    } catch (e) {
      out.push({ image, current: p.tag, latest: null, checkedAt: Date.now(), error: (e as Error).message.slice(0, 120) });
    }
  }
  setSetting("updates", out);
  const n = out.filter((u) => u.latest).length;
  log(`update check: ${images.length} images, ${n} with a newer tag`);
  return out;
}

export const lastUpdates = () => getSetting<UpdateInfo[]>("updates", []);
