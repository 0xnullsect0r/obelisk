"use client";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import type Hls from "hls.js";
import { useMusic } from "@/components/Music";
import { ErrorNote, Loading } from "@/components/ui";
import { api, ApiError, useApi } from "@/lib/client";
import { browserCaps } from "@/lib/caps";
import type { LibraryItem } from "@/lib/types";

interface Sub { index: number; title: string; language: string | null; url: string; forced: boolean; default: boolean }
interface Info {
  itemId: string; playSessionId: string; mediaSourceId: string; mode: "direct" | "remux" | "transcode"; url: string; hls: boolean;
  durationSec: number | null; startSec: number; audioIndex: number | null; subtitleIndex: number;
  streams: { audio: { index: number; title: string; language: string | null }[]; subtitle: { index: number; title: string; text: boolean }[] };
  subtitles: Sub[];
}
const MODE_LABEL = { direct: "Direct play", remux: "Remux", transcode: "Transcoding" };

/**
 * Video player: Jellyfin PlaybackInfo through /api/v1 (direct play → remux → transcode), hls.js
 * for HLS where the browser lacks it, subtitle + audio-track pick, resume, progress reports.
 */
export function Player({ id, startOverride }: { id: string; startOverride: number | null }) {
  const item = useApi<LibraryItem>(`/library/items/${id}`);
  const video = useRef<HTMLVideoElement>(null);
  const hls = useRef<Hls | null>(null);
  const [info, setInfo] = useState<Info | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [sub, setSub] = useState(-1);
  const lastReport = useRef(0);
  const music = useMusic();
  const infoRef = useRef<Info | null>(null);
  infoRef.current = info;

  const report = useCallback((event: "start" | "progress" | "stopped", keepalive = false) => {
    const i = infoRef.current;
    const v = video.current;
    if (!i || !v) return;
    void api("/playback/progress", {
      body: { event, itemId: i.itemId, mediaSourceId: i.mediaSourceId, playSessionId: i.playSessionId, positionSec: v.currentTime, paused: v.paused, audioIndex: i.audioIndex ?? undefined, subtitleIndex: sub, mode: i.mode },
      keepalive,
    }).catch(() => {});
  }, [sub]);

  const load = useCallback(async (opts: { audioIndex?: number; subtitleIndex?: number; startSec?: number; forceTranscode?: boolean }) => {
    setError(null);
    try {
      const i = await api<Info>(`/playback/${id}/info`, { body: { caps: browserCaps(), ...opts } });
      setInfo(i);
      if (opts.subtitleIndex === undefined) setSub(i.subtitles.find((s) => s.forced)?.index ?? -1);
    } catch (e) {
      setError(e instanceof ApiError ? e : new ApiError(0, "Playback failed to start."));
    }
  }, [id]);

  useEffect(() => {
    music?.stop();
    void load(startOverride !== null ? { startSec: startOverride } : {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load]);

  // Attach the source.
  useEffect(() => {
    const v = video.current;
    if (!info || !v) return;
    let destroyed = false;
    const start = info.startSec || 0;
    // Jellyfin's HLS playlists cover the whole item, so positions are absolute in every mode.
    const seek = () => {
      if (start > 0) v.currentTime = start;
    };
    hls.current?.destroy();
    hls.current = null;
    if (info.hls && !v.canPlayType("application/vnd.apple.mpegurl")) {
      void import("hls.js").then(({ default: H }) => {
        if (destroyed) return;
        if (!H.isSupported()) {
          setError(new ApiError(0, "This browser can't play HLS streams."));
          return;
        }
        const h = new H({ startPosition: start > 0 ? start : -1, maxBufferLength: 30 });
        h.loadSource(info.url);
        h.attachMedia(v);
        h.on(H.Events.MANIFEST_PARSED, () => void v.play().catch(() => {}));
        h.on(H.Events.ERROR, (_e, d) => {
          if (d.fatal) setError(new ApiError(0, `Playback error: ${d.details}`));
        });
        hls.current = h;
      });
    } else {
      v.src = info.url;
      v.addEventListener("loadedmetadata", seek, { once: true });
      void v.play().catch(() => {});
    }
    return () => {
      destroyed = true;
      v.removeEventListener("loadedmetadata", seek);
    };
  }, [info]);

  // Show the chosen text subtitle track.
  useEffect(() => {
    const v = video.current;
    if (!v) return;
    for (const t of Array.from(v.textTracks)) t.mode = t.id === `sub-${sub}` ? "showing" : "disabled";
  }, [sub, info]);

  useEffect(() => {
    const stop = () => report("stopped", true);
    window.addEventListener("pagehide", stop);
    return () => {
      window.removeEventListener("pagehide", stop);
      stop();
      hls.current?.destroy();
    };
  }, [report]);

  const i = item.data;
  const changeAudio = (idx: number) => {
    const t = video.current?.currentTime ?? 0;
    report("stopped");
    void load({ audioIndex: idx, subtitleIndex: sub >= 0 && !info?.subtitles.some((s) => s.index === sub) ? sub : undefined, startSec: t });
  };
  const changeSub = (idx: number) => {
    // Text subtitles render in the browser; image subtitles (PGS/VobSub) need a burn-in transcode.
    if (idx < 0 || info?.subtitles.some((s) => s.index === idx)) setSub(idx);
    else {
      const t = video.current?.currentTime ?? 0;
      report("stopped");
      setSub(idx);
      void load({ subtitleIndex: idx, audioIndex: info?.audioIndex ?? undefined, startSec: t });
    }
  };

  return (
    <div className="pt-4">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-3">
        <div className="min-w-0">
          {i?.seriesName ? (
            <Link className="label" href={`/item/${i.seriesId}`}>
              {i.seriesName} · S{i.seasonNumber}E{i.episodeNumber}
            </Link>
          ) : null}
          <h1 className="h3 m-0 truncate">{i?.name ?? " "}</h1>
        </div>
        {info ? (
          <span className={`chip ${info.mode === "transcode" ? "chip-accent" : ""}`} data-testid="play-mode">
            {MODE_LABEL[info.mode]}
          </span>
        ) : null}
      </div>
      <ErrorNote error={error} what="Playback" />
      <div className="player">
        <video
          ref={video}
          controls
          playsInline
          preload="auto"
          data-testid="video"
          data-stream-url={info?.url ?? ""}
          onPlaying={() => {
            if (!lastReport.current) report("start");
            lastReport.current = Date.now();
          }}
          onPause={() => report("progress")}
          onTimeUpdate={() => {
            if (Date.now() - lastReport.current > 10000) {
              lastReport.current = Date.now();
              report("progress");
            }
          }}
          onEnded={() => report("stopped")}
        >
          {info?.subtitles.map((s) => (
            <track key={`${info.playSessionId}-${s.index}`} id={`sub-${s.index}`} kind="subtitles" src={s.url} srcLang={s.language ?? undefined} label={s.title} />
          ))}
        </video>
        {!info && !error ? (
          <div className="p-6">
            <Loading label="Starting" />
          </div>
        ) : null}
      </div>
      {info ? (
        <div className="mt-4 flex flex-wrap gap-4">
          {info.streams.audio.length > 1 ? (
            <label className="field">
              <span className="field__label">Audio</span>
              <select className="field-input w-auto" value={info.audioIndex ?? ""} onChange={(e) => changeAudio(Number(e.target.value))}>
                {info.streams.audio.map((a) => (
                  <option key={a.index} value={a.index}>
                    {a.title}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          {info.streams.subtitle.length ? (
            <label className="field">
              <span className="field__label">Subtitles</span>
              <select className="field-input w-auto" value={sub} onChange={(e) => changeSub(Number(e.target.value))}>
                <option value={-1}>Off</option>
                {info.streams.subtitle.map((s) => (
                  <option key={s.index} value={s.index}>
                    {s.title}
                    {s.text ? "" : " (burned in)"}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          {info.mode !== "transcode" ? (
            <button className="btn btn-secondary btn-sm self-end" onClick={() => void load({ forceTranscode: true, startSec: video.current?.currentTime ?? 0, audioIndex: info.audioIndex ?? undefined })}>
              Stutters? Transcode
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
