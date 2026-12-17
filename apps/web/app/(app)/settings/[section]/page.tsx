import Link from "next/link";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { isAppUserAgent } from "@/lib/android";
import { PageTitle } from "@/components/ui";
import { Backups, Devices, Quality, Security, Services, Storage } from "./sections";
import { Sources } from "./Sources";

const SECTIONS = {
  sources: ["Sources", Sources],
  quality: ["Quality", Quality],
  storage: ["Libraries & storage", Storage],
  devices: ["Devices", Devices],
  security: ["Passkeys & sessions", Security],
  backups: ["Backups", Backups],
  services: ["Services", Services],
} as const;

export const metadata = { title: "Settings" };

export default async function SettingsPage({ params }: { params: Promise<{ section: string }> }) {
  const { section } = await params;
  const s = SECTIONS[section as keyof typeof SECTIONS];
  if (!s) notFound();
  const Section = s[1];
  const inApp = isAppUserAgent((await headers()).get("user-agent"));
  return (
    <>
      {inApp ? null : <PageTitle title="Settings" />}
      <nav className="tabs" aria-label="Settings sections">
        {Object.entries(SECTIONS).map(([k, [label]]) => (
          <Link key={k} href={`/settings/${k}`} className="tab" aria-current={k === section ? "page" : undefined}>
            {label}
          </Link>
        ))}
      </nav>
      <Section />
    </>
  );
}
