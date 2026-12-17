import { headers } from "next/headers";
import { isAppUserAgent } from "@/lib/android";
import { Mark } from "@/components/Shell";

export default async function AuthLayout({ children }: { children: React.ReactNode }) {
  // Inside the Android app's WebView (Settings → Server) the app draws its own bar.
  const inApp = isAppUserAgent((await headers()).get("user-agent"));
  return (
    <>
      {inApp ? null : (
        <header className="site-header">
          <div className="wrap site-header__inner">
            <span className="site-header__name">
              <Mark />
              Obelisk
            </span>
          </div>
        </header>
      )}
      <main className={inApp ? "wrap py-6" : "wrap py-12 sm:py-20"}>
        <div className="mx-auto w-full max-w-[var(--form-max)]">{children}</div>
      </main>
    </>
  );
}
