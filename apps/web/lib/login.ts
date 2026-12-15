import "server-only";
import { NextResponse } from "next/server";
import { createSession, sessionCookie, SESSION_TTL_MS } from "./session";

/** Starts an owner session and returns the response carrying its cookie. */
export function startSession(req: Request, ip: string, data: Record<string, unknown> = {}): NextResponse {
  const s = createSession(req.headers.get("user-agent"), ip);
  const res = NextResponse.json({ ok: true, ...data });
  res.cookies.set(sessionCookie(s.id, SESSION_TTL_MS / 1000));
  return res;
}
