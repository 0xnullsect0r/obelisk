import { NextResponse } from "next/server";
import { version } from "@/lib/config";

/** Public status (no secrets): the unified admin and the container HEALTHCHECK poll it. */
export const dynamic = "force-dynamic";
export function GET() {
  return NextResponse.json({ ok: true, version: version() }, { headers: { "cache-control": "no-store" } });
}
