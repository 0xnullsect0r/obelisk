"use client";
import { useEffect, useState } from "react";
import { Empty, ErrorNote, Loading, Meter, PageTitle, Rule } from "@/components/ui";
import { api, ApiError, useApi, useEvents } from "@/lib/client";
import { ago } from "@/lib/format";
import type { Discs, Drive } from "@/lib/types";

interface Hist { id: number; driveId: string | null; kind: string | null; label: string | null; title: string | null; status: string; error: string | null; startedAt: number; finishedAt: number | null }
interface Review { id: number; source: string; path: string; name: string; kind: string | null; guess: string | null; createdAt: number }
const STATE: Record<Drive["state"], string> = { empty: "No disc", loaded: "Disc in", ripping: "Ripping", transcoding: "Transcoding", done: "Done", error: "Error", unavailable: "Unavailable" };
const MEDIA: Record<string, string> = { cd: "Audio CD", dvd: "DVD", bd: "Blu-ray", data: "Data disc" };

function DriveCard({ d, onAction }: { d: Drive; onAction: (d: Drive, a: "import" | "eject") => void }) {
  const busy = d.state === "ripping" || d.state === "transcoding";
  const log = useApi<{ lines: string[] }>(busy || d.state === "error" ? `/discs/${d.id}/log?lines=200` : null, [d.updatedAt]);
  return (
    <section className="cell p-4" data-testid="drive">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="h3 m-0">{d.name}</h2>
        <span className={`chip ${d.state === "error" ? "chip-danger" : busy ? "chip-accent" : d.state === "done" ? "chip-ok" : ""}`}>{STATE[d.state]}</span>
      </div>
      <p className="mt-2 text-paper">
        {d.state === "empty" ? "Put a CD or DVD in to rip it." : [d.media ? MEDIA[d.media] : null, d.title ?? d.label].filter(Boolean).join(" · ") || "—"}
      </p>
      {d.progress != null && busy ? (
        <div className="my-3">
          <Meter value={d.progress} />
          <span className="font-mono text-xs text-label">{Math.round(d.progress * 100)}%</span>
        </div>
      ) : null}
      <div className="actions mt-3">
        {d.state === "loaded" || d.state === "error" ? (
          <button className="btn btn-primary btn-sm" onClick={() => onAction(d, "import")}>
            Import this disc
          </button>
        ) : null}
        {d.state !== "empty" && d.state !== "unavailable" ? (
          <button className="btn btn-secondary btn-sm" onClick={() => onAction(d, "eject")}>
            Eject
          </button>
        ) : null}
      </div>
      {log.data?.lines.length ? (
        <details className="mt-4" open={busy}>
          <summary className="label">Rip log</summary>
          <pre className="log mt-2">{log.data.lines.join("\n")}</pre>
        </details>
      ) : null}
    </section>
  );
}

function ReviewForm({ r, onDone }: { r: Review; onDone: () => void }) {
  const [type, setType] = useState<"movie" | "tv" | "music">((r.kind as "movie" | "tv" | "music") ?? "movie");
  const [title, setTitle] = useState(r.guess ?? "");
  const [year, setYear] = useState("");
  const [season, setSeason] = useState("");
  const [episode, setEpisode] = useState("");
  const [artist, setArtist] = useState("");
  const [err, setErr] = useState<string | null>(null);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    try {
      await api(`/discs/review/${r.id}`, {
        body: { type, title, year: year ? Number(year) : undefined, season: season ? Number(season) : undefined, episode: episode ? Number(episode) : undefined, artist: artist || undefined },
      });
      onDone();
    } catch (x) {
      setErr(x instanceof ApiError ? x.message : "That didn't work.");
    }
  }
  return (
    <form className="grid gap-3 py-4 sm:grid-cols-[1fr_auto]" onSubmit={submit}>
      <div className="grid gap-3">
        <div className="font-mono text-xs text-label">
          {r.source} · {r.name} · {ago(r.createdAt)}
        </div>
        {err ? <p className="field-error">{err}</p> : null}
        <div className="flex flex-wrap gap-3">
          <select className="field-input w-auto" aria-label="Type" value={type} onChange={(e) => setType(e.target.value as typeof type)}>
            <option value="movie">Film</option>
            <option value="tv">TV episode</option>
            <option value="music">Album</option>
          </select>
          <input className="field-input min-w-48 flex-1" aria-label="Title" placeholder={type === "music" ? "Album title" : type === "tv" ? "Show title" : "Film title"} value={title} onChange={(e) => setTitle(e.target.value)} required />
          {type === "music" ? <input className="field-input w-48" aria-label="Artist" placeholder="Artist" value={artist} onChange={(e) => setArtist(e.target.value)} /> : null}
          <input className="field-input w-24" aria-label="Year" placeholder="Year" inputMode="numeric" value={year} onChange={(e) => setYear(e.target.value.replace(/\D/g, ""))} />
          {type === "tv" ? (
            <>
              <input className="field-input w-24" aria-label="Season" placeholder="Season" inputMode="numeric" value={season} onChange={(e) => setSeason(e.target.value.replace(/\D/g, ""))} />
              <input className="field-input w-24" aria-label="Episode" placeholder="Episode" inputMode="numeric" value={episode} onChange={(e) => setEpisode(e.target.value.replace(/\D/g, ""))} />
            </>
          ) : null}
        </div>
      </div>
      <button className="btn btn-primary self-end">Name and import</button>
    </form>
  );
}

export default function DiscsPage() {
  const first = useApi<Discs>("/discs");
  const [live, setLive] = useState<Discs | null>(null);
  useEvents<Discs>("discs", setLive);
  const hist = useApi<{ items: Hist[] }>("/discs/history", [live]);
  const review = useApi<{ items: Review[] }>("/discs/review");
  const [err, setErr] = useState<ApiError | null>(null);
  const [auto, setAuto] = useState<boolean | null>(null);
  const d = live ?? first.data;
  useEffect(() => {
    if (d) setAuto(d.autoArchive);
  }, [d]);

  async function action(drive: Drive, a: "import" | "eject") {
    setErr(null);
    try {
      await api(`/discs/${drive.id}/${a}`, { body: {} });
      void first.reload();
    } catch (e) {
      setErr(e instanceof ApiError ? e : new ApiError(0, "That didn't work."));
    }
  }
  async function toggleAuto(on: boolean) {
    setAuto(on);
    try {
      await api("/discs/auto-archive", { method: "PUT", body: { on } });
    } catch (e) {
      setAuto(!on);
      setErr(e instanceof ApiError ? e : new ApiError(0, "That didn't work."));
    }
  }

  return (
    <>
      <PageTitle title="Discs">
        <label className="check">
          <input type="checkbox" checked={!!auto} disabled={auto === null} onChange={(e) => toggleAuto(e.target.checked)} />
          <span>Auto-archive: rip every disc as soon as it goes in</span>
        </label>
      </PageTitle>
      <ErrorNote error={err ?? (live ? null : first.error)} what="The disc service" />
      {!d && first.loading ? <Loading /> : null}
      <div className="grid gap-4 md:grid-cols-2">
        {d?.drives.map((x) => (
          <DriveCard key={x.id} d={x} onAction={action} />
        ))}
      </div>
      <Rule label="Review" />
      {review.data && !review.data.items.length ? <p className="text-paper">Nothing to review. Rips that can&apos;t be identified wait here for a name.</p> : null}
      <div className="list">
        {review.data?.items.map((r) => (
          <ReviewForm key={r.id} r={r} onDone={() => void review.reload()} />
        ))}
      </div>
      <Rule label="History" />
      {hist.data && !hist.data.items.length ? <Empty title="No discs ripped yet">Every disc you rip is listed here with how it went.</Empty> : null}
      {hist.data?.items.length ? (
        <table className="dtable">
          <thead>
            <tr>
              <th>Disc</th>
              <th>Kind</th>
              <th>Status</th>
              <th className="num">When</th>
            </tr>
          </thead>
          <tbody>
            {hist.data.items.map((h) => (
              <tr key={h.id}>
                <td>
                  {h.title ?? h.label ?? "Unknown disc"}
                  {h.error ? <div className="text-xs text-danger">{h.error}</div> : null}
                </td>
                <td className="font-mono text-xs uppercase">{h.kind ?? "–"}</td>
                <td>
                  <span className={`chip ${h.status === "failed" || h.status === "error" ? "chip-danger" : h.status === "done" ? "chip-ok" : ""}`}>{h.status}</span>
                </td>
                <td className="num font-mono text-xs">{ago(h.startedAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
    </>
  );
}
