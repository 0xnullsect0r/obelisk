"use client";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { api } from "@/lib/client";
import { browserCaps } from "@/lib/caps";
import { duration } from "@/lib/format";

/**
 * The persistent music player: a queue, two <audio> elements (the next track preloads in the
 * second one, so the hand-over is near-gapless when it can be direct-played), progress reports to
 * Jellyfin, and the Media Session API for lock-screen / hardware controls.
 */
export interface Track { id: string; name: string; artist: string; album: string | null; image: string | null }
interface Info { url: string; playSessionId: string; mediaSourceId: string; mode: "direct" | "remux" | "transcode" }
interface Music {
  queue: Track[];
  index: number;
  playing: boolean;
  play: (tracks: Track[], start?: number) => void;
  enqueue: (tracks: Track[]) => void;
  toggle: () => void;
  next: () => void;
  prev: () => void;
  stop: () => void;
}
const Ctx = createContext<Music | null>(null);
export const useMusic = () => useContext(Ctx);

const infoCache = new Map<string, Promise<Info>>();
function infoFor(id: string): Promise<Info> {
  let p = infoCache.get(id);
  if (!p) {
    p = api<Info>(`/playback/${id}/info`, { body: { caps: browserCaps() } });
    p.catch(() => infoCache.delete(id));
    infoCache.set(id, p);
  }
  return p;
}
const report = (event: "start" | "progress" | "stopped", t: Track, i: Info, positionSec: number, paused = false) =>
  api("/playback/progress", { body: { event, itemId: t.id, mediaSourceId: i.mediaSourceId, playSessionId: i.playSessionId, positionSec, paused, mode: i.mode }, keepalive: event === "stopped" }).catch(() => {});

export function MusicProvider({ children }: { children: ReactNode }) {
  const [queue, setQueue] = useState<Track[]>([]);
  const [index, setIndex] = useState(-1);
  const [playing, setPlaying] = useState(false);
  const [pos, setPos] = useState(0);
  const [dur, setDur] = useState(0);
  const [showQueue, setShowQueue] = useState(false);
  const els = useRef<[HTMLAudioElement | null, HTMLAudioElement | null]>([null, null]);
  const active = useRef(0);
  const loaded = useRef<[string | null, string | null]>([null, null]);
  const current = useRef<{ t: Track; i: Info } | null>(null);
  const lastReport = useRef(0);

  const el = () => els.current[active.current];
  const other = () => els.current[1 - active.current];

  const stopReport = () => {
    const c = current.current;
    const a = el();
    if (c && a) report("stopped", c.t, c.i, a.currentTime);
    current.current = null;
  };

  // Load + play queue[index] (swapping in the preloaded element if it already holds it).
  useEffect(() => {
    if (index < 0 || index >= queue.length) return;
    const t = queue[index];
    let cancelled = false;
    (async () => {
      const i = await infoFor(t.id);
      if (cancelled) return;
      stopReport();
      el()?.pause();
      if (loaded.current[1 - active.current] === t.id) active.current = 1 - active.current;
      const a = el();
      if (!a) return;
      if (loaded.current[active.current] !== t.id) {
        a.src = i.url;
        loaded.current[active.current] = t.id;
      }
      current.current = { t, i };
      await a.play().catch(() => setPlaying(false));
      report("start", t, i, a.currentTime);
      lastReport.current = Date.now();
      // Preload the next one.
      const n = queue[index + 1];
      const b = other();
      if (n && b && loaded.current[1 - active.current] !== n.id) {
        infoFor(n.id).then((ni) => {
          if (cancelled) return;
          b.src = ni.url;
          b.preload = "auto";
          loaded.current[1 - active.current] = n.id;
        }).catch(() => {});
      }
    })().catch(() => setPlaying(false));
    if ("mediaSession" in navigator) {
      navigator.mediaSession.metadata = new MediaMetadata({ title: t.name, artist: t.artist, album: t.album ?? "", artwork: t.image ? [{ src: `${t.image}&w=512`, sizes: "512x512" }] : [] });
    }
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index, queue]);

  const next = useCallback(() => setIndex((i) => (i + 1 < queue.length ? i + 1 : i)), [queue.length]);
  const prev = useCallback(() => {
    const a = el();
    if (a && a.currentTime > 3) a.currentTime = 0;
    else setIndex((i) => Math.max(0, i - 1));
  }, []);
  const toggle = useCallback(() => {
    const a = el();
    if (!a) return;
    if (a.paused) void a.play();
    else a.pause();
  }, []);
  const stop = useCallback(() => {
    stopReport();
    els.current.forEach((a) => {
      if (a) {
        a.pause();
        a.removeAttribute("src");
        a.load();
      }
    });
    loaded.current = [null, null];
    setQueue([]);
    setIndex(-1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const play = useCallback((tracks: Track[], start = 0) => {
    setQueue(tracks);
    setIndex(start);
  }, []);
  const enqueue = useCallback((tracks: Track[]) => {
    setQueue((q) => [...q, ...tracks]);
    setIndex((i) => (i < 0 ? 0 : i));
  }, []);

  useEffect(() => {
    if (!("mediaSession" in navigator)) return;
    const ms = navigator.mediaSession;
    ms.setActionHandler("play", () => void el()?.play());
    ms.setActionHandler("pause", () => el()?.pause());
    ms.setActionHandler("nexttrack", next);
    ms.setActionHandler("previoustrack", prev);
    ms.setActionHandler("seekto", (d) => {
      const a = el();
      if (a && d.seekTime != null) a.currentTime = d.seekTime;
    });
  }, [next, prev]);

  const onTime = (n: 0 | 1) => () => {
    if (n !== active.current) return;
    const a = el();
    const c = current.current;
    if (!a) return;
    setPos(a.currentTime);
    setDur(Number.isFinite(a.duration) ? a.duration : 0);
    if (c && Date.now() - lastReport.current > 15000) {
      lastReport.current = Date.now();
      report("progress", c.t, c.i, a.currentTime, a.paused);
      if ("mediaSession" in navigator && Number.isFinite(a.duration)) {
        try {
          navigator.mediaSession.setPositionState({ duration: a.duration, position: Math.min(a.currentTime, a.duration), playbackRate: 1 });
        } catch {
          // some browsers reject while loading
        }
      }
    }
  };
  const onEnded = (n: 0 | 1) => () => {
    if (n !== active.current) return;
    if (index + 1 < queue.length) setIndex(index + 1);
    else {
      stopReport();
      setPlaying(false);
    }
  };
  const onPlayState = (n: 0 | 1, p: boolean) => () => {
    if (n === active.current) setPlaying(p);
  };

  const t = index >= 0 ? queue[index] : null;
  return (
    <Ctx.Provider value={{ queue, index, playing, play, enqueue, toggle, next, prev, stop }}>
      {children}
      {([0, 1] as const).map((n) => (
        <audio
          key={n}
          ref={(x) => {
            els.current[n] = x;
          }}
          preload="auto"
          onTimeUpdate={onTime(n)}
          onEnded={onEnded(n)}
          onPlay={onPlayState(n, true)}
          onPause={onPlayState(n, false)}
          hidden
        />
      ))}
      {t ? (
        <div className="music-bar" data-testid="music-bar">
          {showQueue ? (
            <div className="wrap max-h-[40vh] overflow-auto border-b border-line py-2">
              <ol className="list m-0 list-none p-0">
                {queue.map((q, i) => (
                  <li key={`${q.id}-${i}`}>
                    <button className="row-btn" onClick={() => setIndex(i)} aria-current={i === index ? "true" : undefined}>
                      <span className="rownum w-8 text-label">{String(i + 1).padStart(2, "0")}</span>
                      <span className={i === index ? "text-accent-bright" : ""}>{q.name}</span>
                      <span className="ml-auto text-label">{q.artist}</span>
                    </button>
                  </li>
                ))}
              </ol>
            </div>
          ) : null}
          <div className="wrap music-bar__inner">
            {t.image ? <img src={`${t.image}&w=96`} alt="" /> : <span className="block h-12 w-12 bg-ink-3" />}
            <div className="min-w-0">
              <div className="truncate text-bone">{t.name}</div>
              <div className="truncate text-sm text-label">{t.artist}</div>
              <input
                type="range"
                aria-label="Position"
                className="mt-1 w-full"
                min={0}
                max={dur || 0}
                step={1}
                value={Math.min(pos, dur || 0)}
                onChange={(e) => {
                  const a = el();
                  if (a) a.currentTime = Number(e.target.value);
                }}
              />
              <div className="font-mono text-xs text-label tnum">
                {duration(pos)} / {duration(dur)}
              </div>
            </div>
            <div className="flex items-center">
              <button className="icon-btn" onClick={prev} aria-label="Previous">|◁</button>
              <button className="icon-btn" onClick={toggle} aria-label={playing ? "Pause" : "Play"}>{playing ? "❚❚" : "▷"}</button>
              <button className="icon-btn" onClick={next} aria-label="Next" disabled={index + 1 >= queue.length}>▷|</button>
              <button className="icon-btn hidden sm:inline-grid" onClick={() => setShowQueue((s) => !s)} aria-expanded={showQueue} aria-label="Queue">≡</button>
              <button className="icon-btn hidden sm:inline-grid" onClick={stop} aria-label="Close player">×</button>
            </div>
          </div>
        </div>
      ) : null}
    </Ctx.Provider>
  );
}
