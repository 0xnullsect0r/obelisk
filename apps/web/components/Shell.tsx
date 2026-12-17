"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { MusicProvider } from "./Music";

const NAV = [
  ["/", "Home"],
  ["/library", "Library"],
  ["/discover", "Discover"],
  ["/downloads", "Downloads"],
  ["/discs", "Discs"],
  ["/settings", "Settings"],
] as const;

export function Mark() {
  // The monolith with a play-triangle pyramidion (PLAN §12); a placeholder until the
  // nullsector-brand mark lands. Drawn in the accent and its bright form only.
  return (
    <svg className="site-header__mark" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M8 9h8v14H8z" fill="var(--accent)" />
      <path d="M8 9l4-8 4 8z" fill="var(--accent-bright)" />
    </svg>
  );
}

/** `embedded`: inside the Android app's WebView, which has its own top bar and navigation. */
export function Shell({ children, embedded = false }: { children: ReactNode; embedded?: boolean }) {
  const path = usePathname();
  const current = (href: string) => (href === "/" ? path === "/" : path === href || path.startsWith(`${href}/`) || (href === "/library" && path.startsWith("/item/")));
  return (
    <MusicProvider>
      {embedded ? null : <header className="site-header">
        <div className="wrap site-header__inner">
          <Link href="/" className="site-header__name" aria-label="Obelisk home">
            <Mark />
            Obelisk
          </Link>
          <nav className="app-nav" aria-label="Sections">
            {NAV.map(([href, label]) => (
              <Link key={href} href={href} className="nav-link" aria-current={current(href) ? "page" : undefined}>
                {label}
              </Link>
            ))}
          </nav>
          <Link href="/search" className="nav-link" aria-current={path === "/search" ? "page" : undefined}>
            Search
          </Link>
        </div>
      </header>}
      <main className={`app-main wrap${embedded ? " app-main--embedded" : ""}`}>{children}</main>
    </MusicProvider>
  );
}
