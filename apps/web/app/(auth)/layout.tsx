import { Mark } from "@/components/Shell";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <header className="site-header">
        <div className="wrap site-header__inner">
          <span className="site-header__name">
            <Mark />
            Obelisk
          </span>
        </div>
      </header>
      <main className="wrap py-12 sm:py-20">
        <div className="mx-auto w-full max-w-[var(--form-max)]">{children}</div>
      </main>
    </>
  );
}
