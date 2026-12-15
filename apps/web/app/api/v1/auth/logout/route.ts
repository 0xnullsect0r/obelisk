import { NextResponse } from "next/server";
import { route } from "@/lib/api";
import { deleteSessionById, sessionCookie } from "@/lib/session";

export const POST = route({ auth: "owner" }, ({ who }) => {
  if (who?.kind === "owner") deleteSessionById(who.sessionId);
  const res = NextResponse.json({ ok: true });
  res.cookies.set(sessionCookie("", 0));
  return res;
});
