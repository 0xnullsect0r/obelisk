"use client";
import { startAuthentication } from "@simplewebauthn/browser";
import { useState } from "react";
import { api, ApiError } from "@/lib/client";

export function LoginForm({ next }: { next: string }) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [code, setCode] = useState("");
  const go = () => window.location.assign(next);

  async function passkey() {
    setBusy(true);
    setError(null);
    try {
      const { options, challengeId } = await api<{ options: Parameters<typeof startAuthentication>[0]["optionsJSON"]; challengeId: string }>("/auth/login/options", { body: {} });
      const response = await startAuthentication({ optionsJSON: options });
      await api("/auth/login/verify", { body: { challengeId, response } });
      go();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "The passkey prompt was cancelled or failed.");
    } finally {
      setBusy(false);
    }
  }

  async function recover(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api("/auth/recovery", { body: { code } });
      window.location.assign("/settings/security");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "That didn't work.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-8">
      <div>
        <h1 className="h2 mb-3">Sign in</h1>
        <p className="text-paper">Obelisk has one owner. Sign in with your passkey.</p>
      </div>
      {error ? (
        <p className="form-summary" role="alert">
          {error}
        </p>
      ) : null}
      <button className="btn btn-primary w-full" onClick={passkey} disabled={busy} data-testid="passkey-login">
        Sign in with a passkey
      </button>
      <form className="form" onSubmit={recover}>
        <div className="label-rule">
          <h2 className="label-rule__text">&mdash; Lost your passkey &mdash;</h2>
          <div className="label-rule__line" aria-hidden="true" />
        </div>
        <div className="field">
          <label className="field__label" htmlFor="code">
            Recovery code
          </label>
          <input id="code" className="field-input font-mono" autoComplete="off" spellCheck={false} placeholder="xxxxx-xxxxx-xxxxx" value={code} onChange={(e) => setCode(e.target.value)} />
          <p className="field__hint">Each code works once. Add a new passkey in Settings right after.</p>
        </div>
        <button className="btn btn-secondary" disabled={busy || !code.trim()}>
          Use recovery code
        </button>
      </form>
    </div>
  );
}
