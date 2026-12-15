"use client";
import Link from "next/link";
import { useState } from "react";
import { ReleaseDialog } from "@/components/ReleaseDialog";
import { Empty, ErrorNote, Loading, Meter, PageTitle, Rule } from "@/components/ui";
import { VpnBadge } from "@/components/VpnBadge";
import { api, ApiError, useApi, useEvents } from "@/lib/client";
import { ago, bytes, duration, speed } from "@/lib/format";
import type { DownloadItem, Downloads } from "@/lib/types";

interface Hist { arr: string; id: number; date: string; event: string; title: string; quality: string | null; itemId: number | null; failed: boolean; message: string | null }
const STATUS_CLS: Record<string, string> = { failed: "chip-danger", stalled: "chip-danger", downloading: "chip-accent", importing: "chip-accent", completed: "chip-ok" };

export default function DownloadsPage() {
  const first = useApi<Downloads>("/downloads");
  const [live, setLive] = useState<Downloads | null>(null);
  useEvents<Downloads>("downloads", setLive);
  const hist = useApi<{ items: Hist[] }>("/downloads/history");
  const [pick, setPick] = useState<{ arr: string; itemId: number; title: string } | null>(null);
  const [err, setErr] = useState<ApiError | null>(null);
  const d = live ?? first.data;

  async function act(i: DownloadItem, action: "pause" | "resume" | "remove" | "retry") {
    if (action === "remove" && !confirm(`Remove “${i.title}” from the queue?`)) return;
    setErr(null);
    try {
      await api(`/downloads/${i.source}/${encodeURIComponent(i.id)}/${action}`, { body: {} });
      void first.reload();
    } catch (e) {
      setErr(e instanceof ApiError ? e : new ApiError(0, "That didn't work."));
    }
  }

  return (
    <>
      <PageTitle title="Downloads">
        {d ? <VpnBadge vpn={d.vpn} /> : null}
      </PageTitle>
      {d && !d.vpn.on ? (
        <p className="mb-6 text-sm text-paper">
          Downloads go out over this server&apos;s own connection. Route them through ProtonVPN in <Link className="link" href="/settings/sources">Settings → Sources</Link>.
        </p>
      ) : null}
      <ErrorNote error={first.error && !live ? first.error : err} what="The download queue" />
      {!d && first.loading ? <Loading /> : null}
      {d && !d.items.length ? (
        <Empty title="Nothing downloading">
          Things you <Link className="link" href="/discover">Get</Link> show up here while they are found, downloaded and imported.
        </Empty>
      ) : null}
      <ul className="list m-0 list-none p-0" data-testid="downloads">
        {d?.items.map((i) => (
          <li key={`${i.source}-${i.id}`} className="py-3" data-testid="download-row">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div className="min-w-0 flex-1 truncate text-bone" title={i.title}>
                {i.title}
              </div>
              <span className={`chip ${STATUS_CLS[i.status] ?? ""}`}>{i.status}</span>
            </div>
            <div className="my-2">
              <Meter value={i.progress} />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-mono text-xs text-label tnum">
                {Math.round(i.progress * 100)}% · {bytes(i.sizeBytes)} · {speed(i.speedBps)} · ETA {i.etaSec != null ? duration(i.etaSec) : "–"} · {i.source}
              </span>
              <span className="flex gap-2">
                {i.status === "paused" ? (
                  <button className="btn btn-secondary btn-sm" onClick={() => act(i, "resume")}>
                    Resume
                  </button>
                ) : i.status === "downloading" || i.status === "queued" || i.status === "stalled" ? (
                  <button className="btn btn-secondary btn-sm" onClick={() => act(i, "pause")}>
                    Pause
                  </button>
                ) : null}
                {i.status === "failed" ? (
                  <button className="btn btn-secondary btn-sm" onClick={() => act(i, "retry")}>
                    Retry
                  </button>
                ) : null}
                {i.arr ? (
                  <button className="btn btn-secondary btn-sm" onClick={() => setPick({ arr: i.arr!.name, itemId: i.arr!.itemId, title: i.title })}>
                    Pick release
                  </button>
                ) : null}
                <button className="btn btn-danger btn-sm" onClick={() => act(i, "remove")}>
                  Remove
                </button>
              </span>
            </div>
            {i.error ? <p className="mt-1 text-sm text-danger">{i.error}</p> : null}
          </li>
        ))}
      </ul>
      <Rule label="History" />
      {hist.data && !hist.data.items.length ? <p className="text-paper">No grabs or imports yet.</p> : null}
      <ul className="list m-0 list-none p-0">
        {hist.data?.items.map((h) => (
          <li key={`${h.arr}-${h.id}`} className="flex flex-wrap items-center gap-3 py-2 text-sm">
            <span className={`chip ${h.failed ? "chip-danger" : ""}`}>{h.event.replace(/([a-z])([A-Z])/g, "$1 $2")}</span>
            <span className="min-w-0 flex-1 truncate" title={h.title}>
              {h.title}
            </span>
            <span className="font-mono text-xs text-label">{ago(h.date)}</span>
            {h.failed && h.itemId ? (
              <button className="btn btn-secondary btn-sm" onClick={() => setPick({ arr: h.arr, itemId: h.itemId!, title: h.title })}>
                Pick release
              </button>
            ) : null}
          </li>
        ))}
      </ul>
      <ReleaseDialog target={pick} onClose={() => setPick(null)} />
    </>
  );
}
