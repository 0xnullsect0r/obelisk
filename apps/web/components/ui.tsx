import type { ReactNode } from "react";
import type { ApiError } from "@/lib/client";

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="empty" role="status">
      <h2>{title}</h2>
      {children ? <p>{children}</p> : null}
    </div>
  );
}

export function ErrorNote({ error, what }: { error: ApiError | null; what?: string }) {
  if (!error) return null;
  const msg =
    error.status === 503 || error.status === 502
      ? `${what ?? "This"} isn't reachable right now (${error.message}). The services may still be starting; Settings → Services shows their state.`
      : error.message;
  return (
    <p className="form-summary" role="alert">
      {msg}
    </p>
  );
}

export function Loading({ label = "Loading" }: { label?: string }) {
  return <p className="label" aria-live="polite">{label}…</p>;
}

export function PageTitle({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4 pt-6 sm:pt-10">
      <h1 className="h2 m-0">{title}</h1>
      {children}
    </div>
  );
}

export function Meter({ value }: { value: number | null | undefined }) {
  const v = Math.max(0, Math.min(1, value ?? 0));
  return (
    <div className="meter" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(v * 100)}>
      <i style={{ width: `${v * 100}%` }} />
    </div>
  );
}

export function Rule({ label }: { label: string }) {
  return (
    <div className="label-rule mb-4 mt-10">
      <h2 className="label-rule__text">&mdash; {label} &mdash;</h2>
      <div className="label-rule__line" aria-hidden="true" />
    </div>
  );
}
