/**
 * Who is the client? X-Forwarded-For / -Proto are believed only when the TCP peer is one of
 * OBELISK_TRUSTED_PROXIES (addresses or CIDRs). The peer address comes from the x-obelisk-peer
 * header, which instrumentation.ts stamps on every incoming request from the socket itself
 * (overwriting anything a client sent). No server-only imports: proxy.ts uses this too.
 */
export const PEER_HEADER = "x-obelisk-peer";

function v4(a: string): bigint | null {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(a);
  if (!m) return null;
  const p = m.slice(1).map(Number);
  if (p.some((x) => x > 255)) return null;
  return BigInt(((p[0] << 24) >>> 0) + (p[1] << 16) + (p[2] << 8) + p[3]);
}

function v6(a: string): bigint | null {
  if (!a.includes(":") || !/^[0-9a-f:.]+$/i.test(a)) return null;
  let s = a.toLowerCase();
  // an embedded IPv4 tail (::ffff:1.2.3.4)
  const tail = /(\d+\.\d+\.\d+\.\d+)$/.exec(s);
  if (tail) {
    const n = v4(tail[1]);
    if (n === null) return null;
    s = s.slice(0, -tail[1].length) + ((n >> 16n) & 0xffffn).toString(16) + ":" + (n & 0xffffn).toString(16);
  }
  const halves = s.split("::");
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(":") : [];
  const rest = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  const fill = 8 - head.length - rest.length;
  if ((halves.length === 1 && fill !== 0) || fill < 0) return null;
  const groups = [...head, ...Array(halves.length === 2 ? fill : 0).fill("0"), ...rest];
  if (groups.length !== 8 || groups.some((g) => !/^[0-9a-f]{1,4}$/.test(g))) return null;
  return groups.reduce((acc, g) => (acc << 16n) + BigInt(parseInt(g, 16)), 0n);
}

/** Normalises an address: strips brackets/zone, folds ::ffff:a.b.c.d to a.b.c.d. */
export function normalizeIp(raw: string): string {
  let a = raw.trim().replace(/^\[|\]$/g, "").replace(/%.*$/, "");
  if (/^::ffff:\d+\.\d+\.\d+\.\d+$/i.test(a)) a = a.slice(7);
  return a.toLowerCase();
}

/** Does `ip` match one entry (an address or a CIDR)? */
export function ipMatches(ip: string, entry: string): boolean {
  const a = normalizeIp(ip);
  const [net, bitsRaw] = entry.trim().split("/");
  const n = normalizeIp(net);
  const a4 = v4(a), n4 = v4(n);
  if (a4 !== null && n4 !== null) {
    const bits = bitsRaw === undefined ? 32 : Number(bitsRaw);
    if (!Number.isInteger(bits) || bits < 0 || bits > 32) return false;
    const mask = bits === 0 ? 0n : ((1n << 32n) - 1n) ^ ((1n << BigInt(32 - bits)) - 1n);
    return (a4 & mask) === (n4 & mask);
  }
  const a6 = v6(a), n6 = v6(n);
  if (a6 !== null && n6 !== null) {
    const bits = bitsRaw === undefined ? 128 : Number(bitsRaw);
    if (!Number.isInteger(bits) || bits < 0 || bits > 128) return false;
    const mask = bits === 0 ? 0n : ((1n << 128n) - 1n) ^ ((1n << BigInt(128 - bits)) - 1n);
    return (a6 & mask) === (n6 & mask);
  }
  return false;
}

export const isTrusted = (ip: string, trusted: readonly string[]): boolean => trusted.some((t) => ipMatches(ip, t));

/**
 * The client address. Untrusted peer: the peer itself. Trusted peer: walk X-Forwarded-For from
 * the right, skipping trusted hops; the first untrusted hop is the client.
 */
export function clientIp(h: Headers, trusted: readonly string[]): string {
  const peer = normalizeIp(h.get(PEER_HEADER) ?? "") || "unknown";
  if (!isTrusted(peer, trusted)) return peer;
  const hops = (h.get("x-forwarded-for") ?? "").split(",").map((s) => normalizeIp(s)).filter(Boolean);
  for (let i = hops.length - 1; i >= 0; i--) if (!isTrusted(hops[i], trusted)) return hops[i].slice(0, 64);
  return hops[0]?.slice(0, 64) ?? peer;
}

/** The scheme the client used: X-Forwarded-Proto only from a trusted peer. */
export function clientProto(h: Headers, trusted: readonly string[], fallback: "http" | "https" = "http"): "http" | "https" {
  const peer = normalizeIp(h.get(PEER_HEADER) ?? "");
  if (!peer || !isTrusted(peer, trusted)) return fallback;
  const p = (h.get("x-forwarded-proto") ?? "").split(",")[0].trim().toLowerCase();
  return p === "https" ? "https" : p === "http" ? "http" : fallback;
}
