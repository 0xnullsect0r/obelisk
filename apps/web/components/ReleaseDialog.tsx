"use client";
import { useEffect, useRef, useState } from "react";
import { ErrorNote, Loading } from "./ui";
import { api, ApiError } from "@/lib/client";
import { bytes } from "@/lib/format";

interface Release { guid: string; indexerId: number; indexer: string | null; title: string; sizeBytes: number | null; seeders: number | null; protocol: string | null; quality: string | null; ageDays: number | null; approved: boolean; rejections: string[] }

/** Manual search ("pick release") for one arr item: list the releases, grab one. */
export function ReleaseDialog({ target, onClose }: { target: { arr: string; itemId: number; title: string } | null; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [items, setItems] = useState<Release[] | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [grabbed, setGrabbed] = useState<string | null>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (target) {
      d.showModal();
      setItems(null);
      setError(null);
      setGrabbed(null);
      api<{ items: Release[] }>(`/downloads/${target.arr}/${target.itemId}/releases`)
        .then((r) => setItems(r.items))
        .catch((e) => setError(e instanceof ApiError ? e : new ApiError(0, "Search failed")));
    } else if (d.open) d.close();
  }, [target]);
  async function grab(r: Release) {
    if (!target) return;
    try {
      await api(`/downloads/${target.arr}/releases/grab`, { body: { guid: r.guid, indexerId: r.indexerId } });
      setGrabbed(r.guid);
    } catch (e) {
      setError(e instanceof ApiError ? e : new ApiError(0, "Grab failed"));
    }
  }
  return (
    <dialog ref={ref} onClose={onClose} aria-labelledby="rel-title">
      <div className="flex items-center justify-between gap-4 border-b border-line p-4">
        <h2 id="rel-title" className="h3 m-0 truncate">
          Pick a release · {target?.title}
        </h2>
        <button className="icon-btn" onClick={() => ref.current?.close()} aria-label="Close">
          ×
        </button>
      </div>
      <div className="max-h-[70vh] overflow-auto p-4">
        <ErrorNote error={error} what="Search" />
        {!items && !error ? <Loading label="Searching every source (this can take a minute)" /> : null}
        {items && !items.length ? <p className="text-paper">No releases found on your sources.</p> : null}
        {items?.length ? (
          <table className="dtable w-full text-sm">
            <thead>
              <tr>
                <th className="text-left">Release</th>
                <th>Quality</th>
                <th className="text-right">Size</th>
                <th className="text-right">Peers</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {items.map((r) => (
                <tr key={r.guid} className="border-t border-line">
                  <td className="py-2 pr-3">
                    <div className="break-all">{r.title}</div>
                    <div className="font-mono text-xs text-label">
                      {r.indexer} · {r.protocol}
                      {r.ageDays != null ? ` · ${r.ageDays} d` : ""}
                    </div>
                    {r.rejections.length ? <div className="text-xs text-danger">{r.rejections.join("; ")}</div> : null}
                  </td>
                  <td className="px-2 font-mono text-xs">{r.quality}</td>
                  <td className="px-2 text-right tnum">{bytes(r.sizeBytes)}</td>
                  <td className="px-2 text-right tnum">{r.seeders ?? "–"}</td>
                  <td className="pl-2 text-right">
                    {grabbed === r.guid ? (
                      <span className="chip chip-ok">Grabbed</span>
                    ) : (
                      <button className={`btn btn-sm ${r.approved ? "btn-primary" : "btn-secondary"}`} onClick={() => grab(r)}>
                        Grab
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : null}
      </div>
    </dialog>
  );
}
