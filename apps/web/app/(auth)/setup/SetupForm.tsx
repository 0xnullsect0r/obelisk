"use client";
import { startRegistration } from "@simplewebauthn/browser";
import { useState } from "react";
import { api, ApiError } from "@/lib/client";

export function SetupForm({ token: initial }: { token: string }) {
  const [token, setToken] = useState(initial);
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const { options, challengeId } = await api<{ options: Parameters<typeof startRegistration>[0]["optionsJSON"]; challengeId: string }>("/auth/setup/options", { body: { token } });
      const response = await startRegistration({ optionsJSON: options });
      await api("/auth/setup/verify", { body: { token, challengeId, response, name: name || "First passkey" } });
      window.location.assign("/");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "The passkey prompt was cancelled or failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="form" onSubmit={submit}>
      <div>
        <h1 className="h2 mb-3">Set up Obelisk</h1>
        <p className="text-paper">Register the owner&apos;s passkey. After this, setup closes for good; more passkeys can be added from Settings.</p>
      </div>
      {error ? (
        <p className="form-summary" role="alert">
          {error}
        </p>
      ) : null}
      <div className="field">
        <label className="field__label" htmlFor="token">
          Setup token
        </label>
        <input id="token" className="field-input font-mono" type="password" autoComplete="off" value={token} onChange={(e) => setToken(e.target.value)} required />
        <p className="field__hint">From Pass (Obelisk / obelisk / setup_token) or the obelisk-web log. Valid 30 minutes.</p>
      </div>
      <div className="field">
        <label className="field__label" htmlFor="name">
          Name this passkey
        </label>
        <input id="name" className="field-input" placeholder="e.g. Phone, Laptop" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
      </div>
      <button className="btn btn-primary" disabled={busy || !token} data-testid="setup-submit">
        Register passkey
      </button>
    </form>
  );
}
