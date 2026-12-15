"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { Tile } from "@/components/Tile";
import { useMusic, type Track } from "@/components/Music";
import { Empty, ErrorNote, Loading, Meter, Rule } from "@/components/ui";
import { useApi } from "@/lib/client";
import { duration, runtime } from "@/lib/format";
import type { LibraryItem } from "@/lib/types";

type Detail = LibraryItem & { streams: { audio: { title: string }[]; subtitle: { title: string }[] }; people: { name: string; role: string | null; kind: string | null }[]; container: string | null };

const toTrack = (t: LibraryItem): Track => ({ id: t.id, name: t.name, artist: t.artists.map((a) => a.name).join(", ") || t.albumArtist || "", album: t.album, image: t.image });

export default function ItemPage() {
  const { id } = useParams<{ id: string }>();
  const item = useApi<Detail>(`/library/items/${id}`);
  const i = item.data;
  const hasChildren = i && ["series", "season", "artist", "album", "playlist", "collection", "folder", "library"].includes(i.type);
  const children = useApi<{ items: LibraryItem[] }>(hasChildren ? `/library/items/${id}/children` : null, [hasChildren]);
  const music = useMusic();
  if (item.error) return <div className="pt-10"><ErrorNote error={item.error} what="This item" /></div>;
  if (!i) return <div className="pt-10"><Loading /></div>;
  const playable = i.type === "movie" || i.type === "episode" || i.type === "video";
  const kids = children.data?.items ?? [];
  const tracks = kids.filter((k) => k.type === "track");
  const meta = [i.year, runtime(i.runtimeSec), i.officialRating, i.rating ? `★ ${i.rating.toFixed(1)}` : null, i.genres.slice(0, 3).join(", ")].filter(Boolean);
  return (
    <article>
      {i.backdrop ? (
        <div className="backdrop -mx-4 sm:-mx-6">
          <img src={`${i.backdrop}&w=1600`} alt="" />
        </div>
      ) : null}
      <div className="mt-6 grid gap-6 sm:grid-cols-[200px_1fr]">
        <div className={`tile__art ${["album", "artist", "track", "playlist"].includes(i.type) ? "square" : ""} hidden sm:block`}>
          {i.image ? <img src={`${i.image}&w=400`} alt="" /> : <span className="tile__fallback">{i.name}</span>}
        </div>
        <div className="min-w-0">
          {i.seriesName ? (
            <Link className="label" href={`/item/${i.seriesId}`}>
              {i.seriesName}
              {i.type === "episode" ? ` · S${i.seasonNumber}E${i.episodeNumber}` : ""}
            </Link>
          ) : null}
          {i.type === "album" && i.artists[0] ? (
            <Link className="label" href={`/item/${i.artists[0].id}`}>
              {i.albumArtist ?? i.artists[0].name}
            </Link>
          ) : null}
          <h1 className="h2 mb-3 mt-1">{i.name}</h1>
          {meta.length ? <p className="font-mono text-sm text-label">{meta.join(" · ")}</p> : null}
          {i.userData.percent ? (
            <div className="my-3 max-w-xs">
              <Meter value={i.userData.percent / 100} />
            </div>
          ) : null}
          <div className="actions my-4">
            {playable ? (
              <>
                <Link className="btn btn-primary" href={`/watch/${i.id}`} data-testid="play">
                  {i.userData.positionSec ? `Resume ${duration(i.userData.positionSec)}` : "Play"}
                </Link>
                {i.userData.positionSec ? (
                  <Link className="btn btn-secondary" href={`/watch/${i.id}?t=0`}>
                    From the start
                  </Link>
                ) : null}
              </>
            ) : null}
            {tracks.length && music ? (
              <>
                <button className="btn btn-primary" onClick={() => music.play(tracks.map(toTrack))}>
                  Play
                </button>
                <button className="btn btn-secondary" onClick={() => music.play([...tracks].sort(() => Math.random() - 0.5).map(toTrack))}>
                  Shuffle
                </button>
                <button className="btn btn-secondary" onClick={() => music.enqueue(tracks.map(toTrack))}>
                  Add to queue
                </button>
              </>
            ) : null}
            {i.type === "track" && music ? (
              <button className="btn btn-primary" onClick={() => music.play([toTrack(i)])}>
                Play
              </button>
            ) : null}
          </div>
          {i.overview ? <p className="reading text-paper">{i.overview}</p> : null}
          {i.people?.length ? (
            <p className="mt-3 text-sm text-label">
              {i.people.filter((p) => p.kind === "Actor").slice(0, 6).map((p) => p.name).join(", ")}
            </p>
          ) : null}
        </div>
      </div>
      {hasChildren ? (
        <>
          <Rule label={i.type === "series" ? "Seasons" : i.type === "season" ? "Episodes" : i.type === "artist" ? "Albums" : tracks.length ? "Tracks" : "Items"} />
          {children.loading ? <Loading /> : null}
          <ErrorNote error={children.error} />
          {!children.loading && !kids.length ? <Empty title="Nothing in here yet">Items appear as soon as they are imported.</Empty> : null}
          {tracks.length ? (
            <ol className="list m-0 list-none p-0" data-testid="tracks">
              {tracks.map((t, n) => (
                <li key={t.id}>
                  <button className="row-btn" onClick={() => music?.play(tracks.map(toTrack), n)} aria-current={music?.queue[music.index]?.id === t.id ? "true" : undefined}>
                    <span className="rownum w-8">{String(t.trackNumber ?? n + 1).padStart(2, "0")}</span>
                    <span className={`min-w-0 flex-1 truncate ${music?.queue[music.index]?.id === t.id ? "text-accent-bright" : ""}`}>{t.name}</span>
                    <span className="font-mono text-sm text-label tnum">{duration(t.runtimeSec)}</span>
                  </button>
                </li>
              ))}
            </ol>
          ) : i.type === "season" ? (
            <ol className="list m-0 list-none p-0">
              {kids.map((e) => (
                <li key={e.id} className="grid grid-cols-[120px_1fr] gap-3 py-3 sm:grid-cols-[200px_1fr]">
                  <Link href={`/watch/${e.id}`} className="tile__art wide block" aria-label={`Play ${e.name}`}>
                    {e.backdrop || e.image ? <img src={`${e.backdrop ?? e.image}&w=400`} alt="" loading="lazy" /> : <span className="tile__fallback">E{e.episodeNumber}</span>}
                    {e.userData.percent ? <Meter value={e.userData.percent / 100} /> : null}
                  </Link>
                  <div className="min-w-0">
                    <Link href={`/item/${e.id}`} className="text-bone">
                      {e.episodeNumber}. {e.name}
                    </Link>
                    <p className="font-mono text-xs text-label">
                      {runtime(e.runtimeSec)}
                      {e.userData.played ? " · watched" : ""}
                    </p>
                    {e.overview ? <p className="line-clamp-2 text-sm text-paper">{e.overview}</p> : null}
                  </div>
                </li>
              ))}
            </ol>
          ) : (
            <div className={`poster-grid ${i.type === "artist" ? "square" : ""}`}>
              {kids.map((k) => (
                <Tile key={k.id} item={k} />
              ))}
            </div>
          )}
        </>
      ) : null}
    </article>
  );
}
