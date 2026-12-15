import { Player } from "./Player";

export const metadata = { title: "Watch" };

export default async function WatchPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ t?: string }> }) {
  const { id } = await params;
  const { t } = await searchParams;
  return <Player id={id} startOverride={t !== undefined ? Math.max(0, Number(t) || 0) : null} />;
}
