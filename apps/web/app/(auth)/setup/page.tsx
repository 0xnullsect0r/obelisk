import { redirect } from "next/navigation";
import { setupOpen } from "@/lib/setup";
import { passkeyCount } from "@/lib/webauthn";
import { SetupForm } from "./SetupForm";

export const metadata = { title: "Set up" };

export default async function SetupPage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  if (passkeyCount() > 0) redirect("/login");
  const { token } = await searchParams;
  if (!setupOpen()) {
    return (
      <div className="grid gap-4">
        <h1 className="h2">Setup has expired</h1>
        <p className="text-paper">
          The first-run setup token is valid for 30 minutes. Issue a new one (<code className="font-mono">deploy/secrets.sh setup-token</code> and push the
          environment again), or, without Pass, restart obelisk-web and use the link it prints to its log.
        </p>
      </div>
    );
  }
  return <SetupForm token={token ?? ""} />;
}
