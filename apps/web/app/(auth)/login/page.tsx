import { redirect } from "next/navigation";
import { passkeyCount } from "@/lib/webauthn";
import { LoginForm } from "./LoginForm";

export const metadata = { title: "Sign in" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  if (passkeyCount() === 0) redirect("/setup");
  const { next } = await searchParams;
  const safe = next && /^\/(?![\/\\])[\x21-\x7e]*$/.test(next) ? next : "/";   // same-origin path only, no control/whitespace tricks
  return <LoginForm next={safe} />;
}
