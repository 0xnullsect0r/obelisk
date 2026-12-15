"use client";
import Link from "next/link";
import type { LibraryItem } from "@/lib/jellyfin";
import { Meter } from "./ui";

const SQUARE = new Set(["album", "artist", "track", "playlist"]);

export function subtitleFor(i: LibraryItem): string {
  if (i.type === "episode") return `${i.seriesName ?? ""} · S${i.seasonNumber ?? "?"}E${i.episodeNumber ?? "?"}`;
  if (i.type === "album" || i.type === "track") return i.albumArtist ?? i.artists.map((a) => a.name).join(", ");
  if (i.type === "series" && i.userData.unplayed) return `${i.userData.unplayed} unwatched`;
  if (i.type === "season") return i.childCount ? `${i.childCount} episodes` : "";
  return i.year ? String(i.year) : "";
}

export function Tile({ item, wide, href }: { item: LibraryItem; wide?: boolean; href?: string }) {
  const shape = wide ? "wide" : SQUARE.has(item.type) ? "square" : "";
  const img = wide ? (item.backdrop ?? item.image) : item.image;
  const progress = item.userData.percent ? item.userData.percent / 100 : null;
  return (
    <Link className="tile" href={href ?? `/item/${item.id}`} data-testid="tile">
      <div className={`tile__art ${shape}`}>
        {img ? <img src={`${img}&w=${wide ? 560 : 320}`} alt="" loading="lazy" /> : <span className="tile__fallback">{item.name}</span>}
        {progress ? <Meter value={progress} /> : null}
      </div>
      <div className="tile__name" title={item.name}>
        {item.type === "episode" && !wide ? item.name : wide && item.type === "episode" ? item.seriesName : item.name}
      </div>
      <div className="tile__sub">{wide && item.type === "episode" ? `S${item.seasonNumber}E${item.episodeNumber} · ${item.name}` : subtitleFor(item)}</div>
    </Link>
  );
}

export function Shelf({ items, wide }: { items: LibraryItem[]; wide?: boolean }) {
  return (
    <div className={`shelf ${wide ? "wide" : ""}`}>
      {items.map((i) => (
        <Tile key={i.id} item={i} wide={wide} href={wide && (i.type === "episode" || i.type === "movie") ? `/watch/${i.id}` : undefined} />
      ))}
    </div>
  );
}
