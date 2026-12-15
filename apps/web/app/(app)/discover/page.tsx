"use client";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { Empty, ErrorNote, Loading, PageTitle } from "@/components/ui";
import { api, ApiError, useApi } from "@/lib/client";

interface Result { kind: "movie" | "tv" | "artist" | "album"; foreignId: string; title: string; year: number | null; overview: string | null; image: string | null; subtitle: string | null; status: "in-library" | "downloading" | "wanted" | "not-added" }
const KINDS = [["movie", "Films"], ["tv", "Shows"], ["music", "Music"]] as const;
const STATUS: Record<Result["status"], [string, string]> = {
  "in-library": ["In library", "chip-ok"],
  downloading: ["Downloading", "chip-accent"],
  wanted: ["Wanted", ""],
  "not-added": ["", ""],
};

function Discover() {
  const sp = useSearchParams();
  const [kind, setKind] = useState<string>("movie");
  const [q, setQ] = useState(sp.get("q") ?? "");
  const [query, setQuery] = useState(q);
  const [added, setAdded] = useState<Record<string, string>>({});
  const [err, setErr] = useState<ApiError | null>(null);
  useEffect(() => {
    const t = setTimeout(() => setQuery(q.trim()), 450);
    return () => clearTimeout(t);
  }, [q]);
  const res = useApi<{ items: Result[] }>(query ? `/discover/search?kind=${kind}&q=${encodeURIComponent(query)}` : null);

  async function get(r: Result) {
    const key = `${r.kind}:${r.foreignId}`;
    setAdded((a) => ({ ...a, [key]: "adding" }));
    setErr(null);
    try {
      const out = await api<{ already?: boolean }>("/discover/get", { body: { kind: r.kind, foreignId: r.foreignId } });
      setAdded((a) => ({ ...a, [key]: out.already ? "searching" : "added" }));
    } catch (e) {
      setAdded((a) => ({ ...a, [key]: "" }));
      setErr(e instanceof ApiError ? e : new ApiError(0, "Couldn't add it."));
    }
  }

  return (
    <>
      <PageTitle title="Discover" />
      <div className="tabs" role="tablist">
        {KINDS.map(([k, l]) => (
          <button key={k} className="tab" role="tab" aria-selected={kind === k} onClick={() => setKind(k)}>
            {l}
          </button>
        ))}
      </div>
      <input className="field-input mb-6 max-w-xl" type="search" placeholder={kind === "music" ? "Artist or album" : kind === "tv" ? "Show title" : "Film title"} aria-label="Search" value={q} onChange={(e) => setQ(e.target.value)} />
      <ErrorNote error={res.error ?? err} what="Search" />
      {!query ? (
        <Empty title="Find something to watch or listen to">
          Search films (Radarr), shows (Sonarr) or music (Lidarr). <strong>Get</strong> adds it with your default quality and starts looking for it on the sources
          you added in Settings → Sources. Without any sources, only discs and the Import folder fill the library.
        </Empty>
      ) : null}
      {res.loading ? <Loading label="Searching" /> : null}
      {query && res.data && !res.data.items.length ? <Empty title="No matches">Try a different spelling, or add the year.</Empty> : null}
      <ul className="list m-0 list-none p-0" data-testid="discover-results">
        {res.data?.items.map((r) => {
          const key = `${r.kind}:${r.foreignId}`;
          const state = added[key];
          const [label, cls] = STATUS[r.status];
          return (
            <li key={key} className="grid grid-cols-[72px_1fr] gap-4 py-4 sm:grid-cols-[96px_1fr_auto]">
              <div className={`tile__art ${r.kind === "artist" || r.kind === "album" ? "square" : ""}`}>
                {r.image ? <img src={r.image} alt="" loading="lazy" /> : <span className="tile__fallback">{r.kind}</span>}
              </div>
              <div className="min-w-0">
                <div className="text-bone">
                  {r.title}
                  {r.year ? <span className="text-label"> ({r.year})</span> : null}
                </div>
                <div className="font-mono text-xs uppercase text-label">
                  {r.kind === "tv" ? "Show" : r.kind}
                  {r.subtitle ? ` · ${r.subtitle}` : ""}
                </div>
                {r.overview ? <p className="mt-1 line-clamp-2 text-sm text-paper">{r.overview}</p> : null}
              </div>
              <div className="col-start-2 flex items-center gap-3 sm:col-start-3">
                {label ? <span className={`chip ${cls}`}>{label}</span> : null}
                {state === "added" || state === "searching" ? (
                  <span className="chip chip-ok">{state === "added" ? "Added · searching" : "Searching"}</span>
                ) : r.status === "not-added" || (r.kind === "album" && r.status === "wanted") ? (
                  <button className="btn btn-primary btn-sm" disabled={state === "adding"} onClick={() => get(r)}>
                    {state === "adding" ? "Adding…" : "Get"}
                  </button>
                ) : null}
              </div>
            </li>
          );
        })}
      </ul>
    </>
  );
}

export default function DiscoverPage() {
  return (
    <Suspense>
      <Discover />
    </Suspense>
  );
}
