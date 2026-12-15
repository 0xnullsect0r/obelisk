import type { Metadata, Viewport } from "next";
import { token } from "@/lib/tokens";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Obelisk", template: "%s · Obelisk" },
  description: "Your media: library, playback, requests, downloads and discs.",
  robots: { index: false, follow: false },
  icons: { icon: [{ url: "/icon.svg", type: "image/svg+xml" }] },
  manifest: "/manifest.webmanifest",
};

export const viewport: Viewport = { themeColor: token("ink"), colorScheme: "dark", viewportFit: "cover" };
export const dynamic = "force-dynamic";

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" data-project="obelisk" suppressHydrationWarning>
      <body className="min-h-dvh" suppressHydrationWarning>
        {children}
      </body>
    </html>
  );
}
