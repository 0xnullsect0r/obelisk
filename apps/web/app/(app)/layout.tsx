import { cookies, headers } from "next/headers";
import { isAppUserAgent } from "@/lib/android";
import { redirect } from "next/navigation";
import { Shell } from "@/components/Shell";
import { readSession, SESSION_COOKIE } from "@/lib/session";
import { passkeyCount } from "@/lib/webauthn";

/** Every app page needs a live owner session (checked in the DB); otherwise /login (or /setup on first run). */
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const sid = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!readSession(sid)) {
    if (passkeyCount() === 0) redirect("/setup");
    redirect("/login");
  }
  return <Shell embedded={isAppUserAgent((await headers()).get("user-agent"))}>{children}</Shell>;
}
