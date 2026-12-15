import { redirect } from "next/navigation";
import { passkeyCount } from "@/lib/webauthn";
import { LoginForm } from "./LoginForm";

export const metadata = { title: "Sign in" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  if (passkeyCount() === 0) redirect("/setup");
  const { next } = await searchParams;
  const safe = next && next.startsWith("/") && !next.startsWith("//") && !next.startsWith("/\\") ? next : "/";
  return <LoginForm next={safe} />;
}
