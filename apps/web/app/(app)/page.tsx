"use client";
import Link from "next/link";
import { useState } from "react";
import { Shelf } from "@/components/Tile";
import { Empty, ErrorNote, Loading, Meter, PageTitle, Rule } from "@/components/ui";
import { VpnBadge } from "@/components/VpnBadge";
import { useApi, useEvents } from "@/lib/client";
import type { Discs, Downloads, LibraryItem } from "@/lib/types";

interface Home { resume: LibraryItem[]; nextUp: LibraryItem[]; latest: { movies: LibraryItem[]; shows: LibraryItem[]; music: LibraryItem[] } }

export default function HomePage() {
  const home = useApi<Home>("/library/home");
  const [live, setDl] = useState<Downloads | null>(null);
  const [liveDiscs, setDiscs] = useState<Discs | null>(null);
  const first = useApi<Downloads>("/downloads");
  const firstDiscs = useApi<Discs>("/discs");
  const dl = live ?? first.data;
  const discs = liveDiscs ?? firstDiscs.data;
  useEvents<Downloads>("downloads", setDl);
  useEvents<Discs>("discs", setDiscs);
  const h = home.data;
  const empty = h && !h.resume.length && !h.nextUp.length && !h.latest.movies.length && !h.latest.shows.length && !h.latest.music.length;
  const active = dl?.items.filter((i) => i.status !== "completed") ?? [];
  const busyDrive = discs?.drives.find((d) => d.state !== "empty" && d.state !== "unavailable");
  return (
    <>
      <PageTitle title="Home">
        <div className="flex flex-wrap gap-2">
          {busyDrive ? (
            <Link href="/discs" className="chip chip-accent">
              Disc: {busyDrive.state}
              {busyDrive.progress != null ? ` ${Math.round(busyDrive.progress * 100)}%` : ""}
            </Link>
          ) : null}
          {dl ? <VpnBadge vpn={dl.vpn} /> : null}
        </div>
      </PageTitle>
      {active.length ? (
        <section aria-label="Active downloads" className="mb-8">
          <Link href="/downloads" className="label">
            {active.length} downloading →
          </Link>
          <ul className="list mt-2 list-none p-0">
            {active.slice(0, 3).map((i) => (
              <li key={`${i.source}-${i.id}`} className="py-2">
                <div className="truncate text-sm">{i.title}</div>
                <Meter value={i.progress} />
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      <ErrorNote error={home.error} what="The library" />
      {home.loading && !h ? <Loading /> : null}
      {empty ? (
        <Empty title="Nothing here yet">
          Your library is empty. Find a film, show or album in <Link className="link" href="/discover">Discover</Link>, put a disc in the drive, or drop files
          into the Import folder. New things show up here as soon as they are in the library.
        </Empty>
      ) : null}
      {h?.resume.length ? (
        <>
          <Rule label="Continue watching" />
          <Shelf items={h.resume} wide />
        </>
      ) : null}
      {h?.nextUp.length ? (
        <>
          <Rule label="Next up" />
          <Shelf items={h.nextUp} wide />
        </>
      ) : null}
      {h?.latest.movies.length ? (
        <>
          <Rule label="Recently added films" />
          <Shelf items={h.latest.movies} />
        </>
      ) : null}
      {h?.latest.shows.length ? (
        <>
          <Rule label="Recently added shows" />
          <Shelf items={h.latest.shows} />
        </>
      ) : null}
      {h?.latest.music.length ? (
        <>
          <Rule label="Recently added music" />
          <Shelf items={h.latest.music} />
        </>
      ) : null}
    </>
  );
}
