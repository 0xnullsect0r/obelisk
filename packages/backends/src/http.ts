// Minimal JSON HTTP helper for backend calls. Every call has a timeout; errors carry status + a short
// body excerpt but never request headers (which hold API keys).
export class BackendError extends Error {
  readonly service: string;
  readonly status: number;
  /** Untruncated response body (may hold structured validation errors). Never includes request headers. */
  readonly body: string;
  constructor(service: string, status: number, message: string, body = "") {
    super(`${service}: ${status} ${message}`);
    this.service = service;
    this.status = status;
    this.body = body;
  }
}

export interface Endpoint {
  service: string;
  baseUrl: string;
  headers?: Record<string, string>;
  timeoutMs?: number;
}

export async function call<T = unknown>(
  ep: Endpoint,
  method: string,
  path: string,
  opts: { query?: Record<string, string | number | boolean | undefined>; body?: unknown; form?: Record<string, string | string[]>; raw?: boolean; timeoutMs?: number } = {},
): Promise<T> {
  const url = new URL(path.replace(/^\//, ""), ep.baseUrl.endsWith("/") ? ep.baseUrl : ep.baseUrl + "/");
  for (const [k, v] of Object.entries(opts.query ?? {})) if (v !== undefined) url.searchParams.set(k, String(v));
  const headers: Record<string, string> = { accept: "application/json", ...ep.headers };
  let body: BodyInit | undefined;
  if (opts.form) {
    const f = new URLSearchParams();
    for (const [k, v] of Object.entries(opts.form)) for (const x of Array.isArray(v) ? v : [v]) f.append(k, x);
    body = f;
    headers["content-type"] = "application/x-www-form-urlencoded";
  } else if (opts.body !== undefined) {
    body = JSON.stringify(opts.body);
    headers["content-type"] = "application/json";
  }
  let res: Response;
  try {
    res = await fetch(url, { method, headers, body, signal: AbortSignal.timeout(opts.timeoutMs ?? ep.timeoutMs ?? 15000) });
  } catch (e) {
    throw new BackendError(ep.service, 0, (e as Error).name === "TimeoutError" ? "timeout" : "unreachable");
  }
  if (!res.ok) {
    const raw = (await res.text().catch(() => "")).slice(0, 65536);
    const text = raw.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 200);
    throw new BackendError(ep.service, res.status, text || res.statusText, raw);
  }
  if (opts.raw) return res as unknown as T;
  if (res.status === 204) return undefined as T;
  const ct = res.headers.get("content-type") ?? "";
  if (ct.includes("json")) return (await res.json()) as T;
  const text = await res.text();
  // Some backends (gluetun) send JSON as text/plain.
  if (/^\s*[{[]/.test(text)) { try { return JSON.parse(text) as T; } catch { /* not JSON after all */ } }
  return text as T;
}
