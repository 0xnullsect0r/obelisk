"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { Tile } from "@/components/Tile";
import { Empty, ErrorNote, Loading, PageTitle } from "@/components/ui";
import { useApi } from "@/lib/client";
import type { LibraryItem } from "@/lib/types";

const KINDS: Record<string, { label: string; type: string; empty: string }> = {
  movies: { label: "Films", type: "movies", empty: "No films yet. Get one from Discover, or rip a DVD in Discs." },
  shows: { label: "Shows", type: "shows", empty: "No shows yet. Add one from Discover; episodes arrive as they are found." },
  artists: { label: "Artists", type: "artists", empty: "No music yet. Add an artist or album from Discover, rip a CD, or drop files into Import." },
  albums: { label: "Albums", type: "albums", empty: "No albums yet. Add one from Discover, rip a CD, or drop files into Import." },
  playlists: { label: "Playlists", type: "playlists", empty: "No playlists yet." },
};
const TABS = ["movies", "shows", "artists", "albums", "playlists"];
const SORTS = [["name", "A–Z"], ["added", "Recently added"], ["year", "Year"], ["played", "Recently played"]] as const;
const PAGE = 60;

export default function LibraryKind() {
  const { kind } = useParams<{ kind: string }>();
  const k = KINDS[kind] ?? KINDS.movies;
  const [sort, setSort] = useState("name");
  const [q, setQ] = useState("");
  const [query, setQuery] = useState("");
  const [items, setItems] = useState<LibraryItem[]>([]);
  const [start, setStart] = useState(0);
  useEffect(() => {
    const t = setTimeout(() => setQuery(q.trim()), 300);
    return () => clearTimeout(t);
  }, [q]);
  useEffect(() => {
    setStart(0);
    setItems([]);
  }, [kind, sort, query]);
  const qs = new URLSearchParams({ type: k.type, sort, start: String(start), limit: String(PAGE) });
  if (query) qs.set("q", query);
  const res = useApi<{ items: LibraryItem[]; total: number }>(`/library/items?${qs}`);
  useEffect(() => {
    if (res.data) setItems((prev) => (start === 0 ? res.data!.items : [...prev, ...res.data!.items.filter((i) => !prev.some((p) => p.id === i.id))]));
  }, [res.data, start]);
  const total = res.data?.total ?? 0;
  return (
    <>
      <PageTitle title="Library" />
      <div className="tabs" role="tablist">
        {TABS.map((t) => (
          <Link key={t} href={`/library/${t}`} className="tab" role="tab" aria-selected={t === kind}>
            {KINDS[t].label}
          </Link>
        ))}
      </div>
      <div className="mb-6 flex flex-wrap gap-3">
        <input className="field-input max-w-xs" type="search" placeholder={`Filter ${k.label.toLowerCase()}`} aria-label="Filter" value={q} onChange={(e) => setQ(e.target.value)} />
        <select className="field-input w-auto" aria-label="Sort" value={sort} onChange={(e) => setSort(e.target.value)}>
          {SORTS.map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </select>
      </div>
      <ErrorNote error={res.error} what="The library" />
      {res.loading && !items.length ? <Loading /> : null}
      {!res.loading && !res.error && !items.length ? <Empty title={query ? "Nothing matches" : `No ${k.label.toLowerCase()}`}>{query ? "Try another word." : k.empty}</Empty> : null}
      <div className={`poster-grid ${kind === "movies" || kind === "shows" ? "" : "square"}`}>
        {items.map((i) => (
          <Tile key={i.id} item={i} />
        ))}
      </div>
      {items.length < total ? (
        <div className="mt-6">
          <button className="btn btn-secondary" disabled={res.loading} onClick={() => setStart(items.length)}>
            More ({total - items.length} left)
          </button>
        </div>
      ) : null}
    </>
  );
}
