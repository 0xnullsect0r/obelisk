"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Tile } from "@/components/Tile";
import { Empty, ErrorNote, Loading, PageTitle } from "@/components/ui";
import { useApi } from "@/lib/client";
import type { LibraryItem } from "@/lib/types";

export default function SearchPage() {
  const [q, setQ] = useState("");
  const [query, setQuery] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setQuery(q.trim()), 300);
    return () => clearTimeout(t);
  }, [q]);
  const res = useApi<{ items: LibraryItem[] }>(query ? `/library/search?q=${encodeURIComponent(query)}` : null);
  return (
    <>
      <PageTitle title="Search the library" />
      <input className="field-input mb-6 max-w-xl" type="search" autoFocus placeholder="Films, shows, episodes, artists, albums, tracks" aria-label="Search" value={q} onChange={(e) => setQ(e.target.value)} />
      <ErrorNote error={res.error} what="The library" />
      {res.loading ? <Loading label="Searching" /> : null}
      {query && res.data && !res.data.items.length ? (
        <Empty title="Not in the library">
          Nothing called &ldquo;{query}&rdquo; yet. <Link className="link" href={`/discover?q=${encodeURIComponent(query)}`}>Look for it in Discover</Link>.
        </Empty>
      ) : null}
      <div className="poster-grid">{res.data?.items.map((i) => <Tile key={i.id} item={i} />)}</div>
    </>
  );
}
