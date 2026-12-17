import "server-only";
import { arr, arrEndpoint } from "@obelisk/backends";
import { HttpError } from "./api";

/**
 * Settings → Sources wraps Prowlarr's indexer schema API. Obelisk ships no indexers and preloads
 * none: the owner picks a definition and fills its fields. The schema list (~hundreds of entries)
 * is cached for 10 minutes.
 */
export interface Field { name: string; label?: string; type?: string; value?: unknown; helpText?: string; advanced?: boolean; hidden?: string; selectOptions?: { value: unknown; name: string }[]; privacy?: string }
export interface Schema { name?: string; definitionName?: string; implementation: string; implementationName?: string; configContract?: string; protocol?: string; privacy?: string; description?: string; fields: Field[]; appProfileId?: number; enable?: boolean; tags?: number[] }

let cache: { at: number; list: Schema[] } | null = null;
export async function schemas(): Promise<Schema[]> {
  if (cache && Date.now() - cache.at < 600_000) return cache.list;
  const list = await arr<Schema[]>("prowlarr", "GET", "indexer/schema", { timeoutMs: 60000 });
  cache = { at: Date.now(), list };
  return list;
}
export const keyOf = (s: Schema) => s.definitionName || s.implementation;

export function mapField(f: Field) {
  return {
    name: f.name, label: f.label ?? f.name, type: f.type ?? "textbox", value: f.privacy && f.privacy !== "normal" ? null : (f.value ?? null),
    help: f.helpText ?? null, advanced: !!f.advanced, secret: f.type === "password" || (!!f.privacy && f.privacy !== "normal"),
    options: f.selectOptions?.map((o) => ({ value: o.value, name: o.name })) ?? null,
  };
}

/**
 * Cloudflare. Some public sites answer bots with Cloudflare's challenge page, which Prowlarr reports as
 * "blocked by CloudFlare Protection". The stack runs FlareSolverr (a headless browser) and the
 * provisioner registers it in Prowlarr as an indexer proxy tagged "flaresolverr"; Prowlarr only routes
 * an indexer through it when the indexer carries the same tag. These definitions get the tag up front;
 * any other indexer gets it when its test or save comes back with the Cloudflare error.
 */
export const FLARESOLVERR_TAG = "flaresolverr";
export const CLOUDFLARE_DEFINITIONS = new Set(["1337x"]);
/** Definitions known to stay flaky even through FlareSolverr (Cloudflare changes its challenge often). */
export const FLAKY_DEFINITIONS = new Set(["1337x"]);
export const isCloudflareError = (msg: string) => /cloudflare/i.test(msg);

/** The proxy tag id, or null if setup hasn't registered FlareSolverr yet. */
export async function flareSolverr(): Promise<{ tagId: number | null; proxy: boolean }> {
  const [tags, proxies] = await Promise.all([
    arr<{ id: number; label: string }[]>("prowlarr", "GET", "tag"),
    arr<{ implementation: string; tags?: number[] }[]>("prowlarr", "GET", "indexerProxy"),
  ]);
  const tagId = tags.find((t) => t.label === FLARESOLVERR_TAG)?.id ?? null;
  return { tagId, proxy: tagId != null && proxies.some((p) => p.implementation === "FlareSolverr" && p.tags?.includes(tagId)) };
}

/** A full indexer body from a definition + the owner's field values. */
export async function buildIndexer(definition: string, name: string | undefined, values: Record<string, unknown>, enable = true, viaFlareSolverr = CLOUDFLARE_DEFINITIONS.has(definition)): Promise<Schema> {
  const s = (await schemas()).find((x) => keyOf(x) === definition);
  if (!s) throw new HttpError(404, "unknown indexer definition");
  const profiles = await arr<{ id: number }[]>("prowlarr", "GET", "appprofile");
  let tags: number[] = [];
  if (viaFlareSolverr) {
    const fs = await flareSolverr();
    if (!fs.proxy || fs.tagId == null) throw new HttpError(503, "This source needs FlareSolverr, which isn't set up in Prowlarr yet. Run the provisioner again (Settings → Services) and retry.", { service: "flaresolverr" });
    tags = [fs.tagId];
  }
  return {
    ...s,
    name: name?.trim() || s.name || definition,
    enable,
    appProfileId: profiles[0]?.id ?? 1,
    tags,
    fields: s.fields.map((f) => (Object.hasOwn(values, f.name) ? { ...f, value: values[f.name] } : f)),
  };
}

/**
 * POST an indexer body to Prowlarr ("indexer/test" or "indexer", both validate by testing the site).
 * Raw fetch so Prowlarr's validation messages (a JSON array on 400) reach the owner in full.
 */
async function post<T>(path: string, body: Schema, slow: boolean): Promise<{ ok: true; data: T } | { ok: false; errors: string[] }> {
  const ep = arrEndpoint("prowlarr");
  // Through FlareSolverr one solve can take its full request timeout and Prowlarr retries, so allow longer.
  const timeoutMs = slow ? 400000 : 90000;   // one solve ≈ 2 min, FlareSolverr limit 180 s, Prowlarr retries once
  let timedOut = false;
  const res = await fetch(new URL(path, ep.baseUrl), {
    method: "POST",
    headers: { ...ep.headers, "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  }).catch((e: unknown) => { timedOut = (e as Error)?.name === "TimeoutError"; return null; });
  if (!res && timedOut) {
    return { ok: false, errors: [slow
      ? `No answer from the site within ${timeoutMs / 1000} seconds: FlareSolverr was still trying to get past Cloudflare's check. This site is often flaky; try again in a few minutes.`
      : `No answer from the site within ${timeoutMs / 1000} seconds; it may be down or very slow. Try again later.`] };
  }
  if (!res) throw new HttpError(503, "Prowlarr is unavailable", { service: "prowlarr" });
  if (res.ok) return { ok: true, data: (await res.json().catch(() => null)) as T };
  if (res.status !== 400) throw new HttpError(502, "Prowlarr is unavailable", { service: "prowlarr" });
  const raw = (await res.json().catch(() => [])) as { errorMessage?: string }[];
  const errors = Array.isArray(raw) ? raw.map((x) => x.errorMessage ?? "").filter(Boolean) : [];
  return { ok: false, errors: errors.length ? errors : ["The indexer test failed."] };
}

/**
 * Test or save an indexer. Known Cloudflare sites go through FlareSolverr from the start; any other
 * site that comes back "blocked by CloudFlare Protection" is retried once through FlareSolverr.
 */
export async function submitIndexer<T>(path: "indexer" | "indexer/test", definition: string, name: string | undefined, values: Record<string, unknown>, enable = true) {
  let via = CLOUDFLARE_DEFINITIONS.has(definition);
  let r = await post<T>(path, await buildIndexer(definition, name, values, enable, via), via);
  if (!r.ok && !via && r.errors.some(isCloudflareError)) {
    via = true;
    r = await post<T>(path, await buildIndexer(definition, name, values, enable, true), true);
  }
  if (!r.ok && via) r = { ok: false, errors: r.errors.map(explainFlareSolverrError) };
  if (!r.ok) {
    const label = name?.trim() || definition;
    r = { ok: false, errors: r.errors.map((e) => (/should be unique/i.test(e) ? `There is already a source named “${label}”. Remove it first or pick another name.` : e)) };
  }
  return { ...r, flaresolverr: via };
}

/** Prowlarr's errors when the proxy path fails, in words that say what happened. */
function explainFlareSolverrError(msg: string): string {
  if (isCloudflareError(msg)) return `${msg} FlareSolverr was used but didn't get past Cloudflare this time; this site is often flaky, so try again in a few minutes.`;
  if (/flaresolverr|8191|proxy/i.test(msg)) return `${msg} (FlareSolverr, the Cloudflare helper, didn't answer; check it under Settings → Services.)`;
  if (/timed? ?out|timeout|unavailable/i.test(msg)) return `${msg} (This went through FlareSolverr, which timed out solving Cloudflare's check.) Going through FlareSolverr is slow and this site is often flaky; try again in a few minutes.`;
  return msg;
}
