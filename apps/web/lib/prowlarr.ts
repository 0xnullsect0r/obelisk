import "server-only";
import { arr } from "@obelisk/backends";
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

/** A full indexer body from a definition + the owner's field values. */
export async function buildIndexer(definition: string, name: string | undefined, values: Record<string, unknown>, enable = true): Promise<Schema> {
  const s = (await schemas()).find((x) => keyOf(x) === definition);
  if (!s) throw new HttpError(404, "unknown indexer definition");
  const profiles = await arr<{ id: number }[]>("prowlarr", "GET", "appprofile");
  return {
    ...s,
    name: name?.trim() || s.name || definition,
    enable,
    appProfileId: profiles[0]?.id ?? 1,
    tags: [],
    fields: s.fields.map((f) => (Object.hasOwn(values, f.name) ? { ...f, value: values[f.name] } : f)),
  };
}
