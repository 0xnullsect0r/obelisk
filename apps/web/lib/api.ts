import "server-only";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { BackendError } from "@obelisk/backends";
import { principalFrom, type Principal } from "./auth";
import { clientIp } from "./forwarded";
import { publicOrigin, trustedProxies } from "./config";
import { csrfOk } from "./csrf";
import { allow } from "./ratelimit";
import { sessionCookie } from "./session";

export class HttpError extends Error {
  constructor(readonly status: number, message: string, readonly extra: Record<string, unknown> = {}) {
    super(message);
  }
}

export const json = (data: unknown, init?: number | ResponseInit) =>
  NextResponse.json(data, typeof init === "number" ? { status: init } : init);

export async function body<T>(req: Request, schema: z.ZodType<T>): Promise<T> {
  let raw: unknown;
  try {
    const text = await req.text();
    raw = text ? JSON.parse(text) : {};
  } catch {
    throw new HttpError(400, "invalid JSON body");
  }
  const r = schema.safeParse(raw);
  if (!r.success) throw new HttpError(400, "invalid request", { issues: r.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })) });
  return r.data;
}

export type Auth = "public" | "any" | "owner";
export interface Ctx<P> {
  req: NextRequest;
  params: P;
  who: Principal | null;
  ip: string;
}
interface Opts {
  auth: Auth;
  /** Rate limit per client address: [bucket, max, windowSec]. */
  limit?: [string, number, number];
  /** Skip the Origin check (only the public device-claim endpoint, which the app calls). */
  noCsrf?: boolean;
}

/** Maps a thrown error to a JSON response; backend details never include request headers. */
export function errorResponse(e: unknown): Response {
  if (e instanceof HttpError) return json({ error: e.message, ...e.extra }, e.status);
  if (e instanceof BackendError) {
    if (e.status === 404) return json({ error: "not found", service: e.service }, 404);
    if (e.status === 400 || e.status === 409) return json({ error: e.message.replace(/^[^:]+: \d+ /, ""), service: e.service }, e.status);
    console.error(`[api] ${e.message}`);
    return json({ error: `${e.service} is unavailable`, service: e.service }, e.status === 0 ? 503 : 502);
  }
  if (e instanceof Error && /^missing env /.test(e.message)) {
    console.error(`[api] ${e.message}`);
    return json({ error: "not configured" }, 503);
  }
  console.error("[api]", e);
  return json({ error: "internal error" }, 500);
}

/** Wraps a route handler with auth, CSRF, rate limiting, sliding session cookies and error mapping. */
export function route<P = Record<string, string>>(opts: Opts, fn: (c: Ctx<P>) => Promise<Response> | Response) {
  return async (req: NextRequest, ctx: { params: Promise<P> }): Promise<Response> => {
    try {
      const ip = clientIp(req.headers, trustedProxies());
      const who = principalFrom(req.headers, ip);
      if (opts.auth !== "public" && !who) return json({ error: "unauthorized" }, 401);
      if (opts.auth === "owner" && who?.kind !== "owner") return json({ error: "forbidden for device tokens" }, 403);
      if (who?.kind !== "device" && !opts.noCsrf && !csrfOk(req.method, req.headers, publicOrigin())) return json({ error: "cross-site request refused" }, 403);
      if (opts.limit && !allow(`${opts.limit[0]}:${ip}`, opts.limit[1], opts.limit[2])) return json({ error: "too many attempts, wait a few minutes" }, 429);
      const res = await fn({ req, params: ctx?.params ? await ctx.params : ({} as P), who, ip });
      if (who?.kind === "owner" && who.slid) {
        const c = sessionCookie(who.sessionId, Math.floor((who.expiresAt - Date.now()) / 1000));
        try {
          res.headers.append("set-cookie", `${c.name}=${c.value}; Path=/; Max-Age=${c.maxAge}; HttpOnly; Secure; SameSite=Lax`);
        } catch {
          // immutable headers (a piped upstream response): the next JSON call refreshes it
        }
      }
      return res;
    } catch (e) {
      return errorResponse(e);
    }
  };
}

export const nocache = { "cache-control": "no-store" };
