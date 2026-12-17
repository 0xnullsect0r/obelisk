"use client";
import { startRegistration } from "@simplewebauthn/browser";
import { useEffect, useState } from "react";
import { Empty, ErrorNote, Loading, Rule } from "@/components/ui";
import { api, ApiError, useApi } from "@/lib/client";
import { ago, bytes } from "@/lib/format";

function useAction() {
  const [err, setErr] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<unknown>) => {
    setErr(null);
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      setErr(e instanceof ApiError ? e : new ApiError(0, "That didn't work."));
    } finally {
      setBusy(false);
    }
  };
  return { err, busy, run };
}

/* ---------------------------------------------------------------- Quality */
interface ArrQ { available: boolean; profiles?: { id: number; name: string }[]; rootFolders?: { path: string; freeBytes: number | null }[]; metadataProfiles?: { id: number; name: string }[] | null; chosen?: { profileId: number | null; rootFolder: string | null; metadataProfileId: number | null } }
const ARR_LABEL = { radarr: "Films (Radarr)", sonarr: "Shows (Sonarr)", lidarr: "Music (Lidarr)" } as const;

function StreamingCap() {
  const s = useApi<{ maxBitrate: number; default: number }>("/settings/streaming");
  const [mbps, setMbps] = useState<string>("");
  const a = useAction();
  useEffect(() => { if (s.data) setMbps(String(s.data.maxBitrate / 1_000_000)); }, [s.data]);
  return (
    <fieldset className="fieldset grid gap-3">
      <legend className="h3 mb-2">Streaming</legend>
      <p className="reading text-sm text-paper">Streams leave home through the uplink, so higher-bitrate files are transcoded down to this cap (default {s.data ? s.data.default / 1_000_000 : 12} Mbit/s).</p>
      <div className="flex flex-wrap items-end gap-3">
        <label className="field">
          <span className="field__label">Max bitrate (Mbit/s)</span>
          <input className="field-input w-28" type="number" min={1} max={200} step={1} value={mbps} onChange={(e) => setMbps(e.target.value)} />
        </label>
        <button type="button" className="btn btn-secondary" disabled={a.busy || !mbps} onClick={() => void a.run(async () => { await api("/settings/streaming", { method: "PUT", body: { maxBitrate: Math.round(Number(mbps) * 1_000_000) } }); await s.reload(); })}>{a.busy ? "Saving…" : "Save cap"}</button>
      </div>
      <ErrorNote error={s.error ?? a.err} />
    </fieldset>
  );
}

export function Quality() {
  const q = useApi<Record<keyof typeof ARR_LABEL, ArrQ>>("/settings/quality");
  const [sel, setSel] = useState<Record<string, { profileId?: number; rootFolder?: string; metadataProfileId?: number }>>({});
  const [saved, setSaved] = useState(false);
  const a = useAction();
  useEffect(() => {
    if (q.data) setSel(Object.fromEntries(Object.entries(q.data).map(([k, v]) => [k, { profileId: v.chosen?.profileId ?? undefined, rootFolder: v.chosen?.rootFolder ?? undefined, metadataProfileId: v.chosen?.metadataProfileId ?? undefined }])));
  }, [q.data]);
  return (
    <form className="grid gap-6" onSubmit={(e) => { e.preventDefault(); void a.run(async () => { await api("/settings/quality", { method: "PUT", body: sel }); setSaved(true); }); }}>
      <StreamingCap />
      <p className="reading text-sm text-paper">What Get uses when it adds something. Profiles come from Recyclarr&apos;s TRaSH sync (1080p WEB, favouring direct play).</p>
      <ErrorNote error={q.error ?? a.err} />
      {q.loading ? <Loading /> : null}
      {q.data &&
        (Object.keys(ARR_LABEL) as (keyof typeof ARR_LABEL)[]).map((k) => {
          const v = q.data![k];
          const s = sel[k] ?? {};
          const set = (p: Partial<typeof s>) => { setSaved(false); setSel((x) => ({ ...x, [k]: { ...x[k], ...p } })); };
          return (
            <fieldset key={k} className="fieldset grid gap-3">
              <legend className="h3 mb-2">{ARR_LABEL[k]}</legend>
              {!v?.available ? <p className="text-label">Not reachable right now.</p> : (
                <div className="flex flex-wrap gap-4">
                  <label className="field">
                    <span className="field__label">Quality profile</span>
                    <select className="field-input w-auto" value={s.profileId ?? ""} onChange={(e) => set({ profileId: Number(e.target.value) })}>
                      {v.profiles?.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                    </select>
                  </label>
                  <label className="field">
                    <span className="field__label">Root folder</span>
                    <select className="field-input w-auto" value={s.rootFolder ?? ""} onChange={(e) => set({ rootFolder: e.target.value })}>
                      {v.rootFolders?.map((r) => <option key={r.path} value={r.path}>{r.path} ({bytes(r.freeBytes)} free)</option>)}
                    </select>
                  </label>
                  {v.metadataProfiles ? (
                    <label className="field">
                      <span className="field__label">Metadata profile</span>
                      <select className="field-input w-auto" value={s.metadataProfileId ?? ""} onChange={(e) => set({ metadataProfileId: Number(e.target.value) })}>
                        {v.metadataProfiles.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                      </select>
                    </label>
                  ) : null}
                </div>
              )}
            </fieldset>
          );
        })}
      <div className="actions">
        <button className="btn btn-primary" disabled={a.busy || !q.data}>Save</button>
        {saved ? <span className="chip chip-ok self-center">Saved</span> : null}
      </div>
    </form>
  );
}

/* ---------------------------------------------------------------- Storage */
interface StorageData { disks: Record<string, { total: number; used: number; free: number }> | null; snapraid: Record<string, unknown> | null; smart: unknown; libraries: { name: string; type: string | null; paths: string[] }[] | null }

/** One SnapRAID run ({op, result, detail, at}) as text: "ok · Nothing to do · 3 h ago". */
function snapLine(v: unknown): string {
  if (v && typeof v === "object") {
    const r = v as { result?: string; detail?: string; at?: string };
    return [r.result, r.detail, r.at ? ago(Date.parse(r.at)) : null].filter(Boolean).join(" · ");
  }
  return typeof v === "number" && v > 1e12 ? ago(v) : String(v);
}

export function Storage() {
  const s = useApi<StorageData>("/settings/storage");
  const d = s.data;
  type Smart = { size?: string; label?: string | null; source?: string; passed?: boolean | null; temperature?: number | null; power_on_hours?: number | null; reallocated?: number | null; pending?: number | null };
  const smartRaw = (d?.smart ?? null) as Record<string, Smart | string> | null;
  const smart = smartRaw ? Object.entries(smartRaw).filter((e): e is [string, Smart] => typeof e[1] === "object" && e[1] !== null) : [];
  const smartAt = typeof smartRaw?._checkedAt === "string" ? smartRaw._checkedAt : null;
  return (
    <div>
      <ErrorNote error={s.error} />
      {s.loading ? <Loading /> : null}
      <Rule label="Space" />
      {d?.disks && Object.keys(d.disks).length ? (
        <table className="dtable">
          <thead><tr><th>Mount</th><th className="num">Used</th><th className="num">Free</th><th className="num">Total</th></tr></thead>
          <tbody>
            {Object.entries(d.disks).map(([m, x]) => (
              <tr key={m}><td className="font-mono">{m}</td><td className="num">{bytes(x.used)}</td><td className="num">{bytes(x.free)}</td><td className="num">{bytes(x.total)}</td></tr>
            ))}
          </tbody>
        </table>
      ) : <p className="text-label">No disk figures yet.</p>}
      <Rule label="SnapRAID" />
      {d?.snapraid && Object.keys(d.snapraid).length ? (
        <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1 text-sm">
          {Object.entries(d.snapraid).map(([k, v]) => (
            <div key={k} className="contents"><dt className="label">{k}</dt><dd className="m-0 font-mono">{snapLine(v)}</dd></div>
          ))}
        </dl>
      ) : <p className="text-label">No SnapRAID sync recorded yet.</p>}
      <Rule label="Disk health" />
      {smart.length ? (
        <table className="dtable">
          <thead><tr><th>Disk</th><th>Role</th><th>Health</th><th className="num">Temp</th><th className="num">Hours</th><th className="num">Realloc / pending</th></tr></thead>
          <tbody>{smart.map(([serial, x]) => (
            <tr key={serial}>
              <td className="font-mono text-xs">{serial}<div className="text-label">{x.size}</div></td>
              <td>{x.label ?? "–"}</td>
              <td>{x.source === "virtual" ? <span className="text-label">virtual disk</span> : <span className={`chip ${x.passed === false || (x.reallocated ?? 0) > 0 || (x.pending ?? 0) > 0 ? "chip-danger" : "chip-ok"}`}>{x.passed === false ? "failing" : (x.reallocated ?? 0) > 0 || (x.pending ?? 0) > 0 ? "watch" : "ok"}</span>}</td>
              <td className="num">{x.temperature != null ? `${x.temperature} °C` : "–"}</td>
              <td className="num">{x.power_on_hours != null ? x.power_on_hours.toLocaleString() : "–"}</td>
              <td className="num">{x.reallocated != null ? `${x.reallocated} / ${x.pending ?? 0}` : "–"}</td>
            </tr>
          ))}</tbody>
        </table>
      ) : <p className="text-label">No SMART data yet.</p>}
      {smartAt ? <p className="text-label mt-2">SMART read on the Proxmox host {ago(Date.parse(smartAt))}; the OS and app-data disks are virtual and have no SMART of their own.</p> : null}
      <Rule label="Libraries" />
      {d?.libraries?.length ? (
        <table className="dtable">
          <thead><tr><th>Library</th><th>Type</th><th>Folders</th></tr></thead>
          <tbody>{d.libraries.map((l) => <tr key={l.name}><td>{l.name}</td><td className="font-mono text-xs uppercase">{l.type}</td><td className="font-mono text-xs">{l.paths.join(", ")}</td></tr>)}</tbody>
        </table>
      ) : <p className="text-label">Jellyfin libraries aren&apos;t set up yet (the provisioner creates Movies, TV and Music).</p>}
    </div>
  );
}

/* ---------------------------------------------------------------- Devices */
interface Device { id: string; name: string; platform: string | null; createdAt: number; lastSeenAt: number | null; parentId?: string | null }
interface Pair { code: string; url: string; qr: string; expiresAt: number }

export function Devices() {
  const list = useApi<{ items: Device[] }>("/devices");
  const [pair, setPair] = useState<Pair | null>(null);
  const [left, setLeft] = useState(0);
  const a = useAction();
  useEffect(() => {
    if (!pair) return;
    const t = setInterval(() => {
      const s = Math.max(0, Math.round((pair.expiresAt - Date.now()) / 1000));
      setLeft(s);
      if (s === 0) setPair(null);
      if (s % 5 === 0) void list.reload();
    }, 1000);
    return () => clearInterval(t);
  }, [pair, list]);
  return (
    <div>
      <ErrorNote error={list.error ?? a.err} />
      <Rule label="Pair a device" />
      <p className="reading text-sm text-paper">Open Obelisk for Android, choose Pair, and scan this code (or type it). The code works once, for 5 minutes.</p>
      {pair ? (
        <div className="mt-4 flex flex-wrap items-center gap-6" data-testid="pairing">
          <div className="qr" dangerouslySetInnerHTML={{ __html: pair.qr }} />
          <div>
            <div className="h2 font-mono tracking-widest" data-testid="pair-code">{pair.code}</div>
            <p className="font-mono text-sm text-label">valid {Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")}</p>
          </div>
        </div>
      ) : (
        <button className="btn btn-primary mt-2" disabled={a.busy} onClick={() => a.run(async () => { const p = await api<Pair>("/devices/pair", { body: {} }); setPair(p); setLeft(300); })}>Pair a device</button>
      )}
      <Rule label="Paired devices" />
      {list.data && !list.data.items.length ? <Empty title="No devices">Paired phones and tablets are listed here; revoke one and it signs out at its next request.</Empty> : null}
      {list.data?.items.length ? (
        <table className="dtable">
          <thead><tr><th>Device</th><th>Platform</th><th>Paired</th><th>Last seen</th><th /></tr></thead>
          <tbody>
            {list.data.items.map((d) => (
              <tr key={d.id}>
                <td>{d.name}</td><td className="font-mono text-xs uppercase">{d.platform}</td><td>{ago(d.createdAt)}</td><td>{ago(d.lastSeenAt)}</td>
                <td className="num"><button className="btn btn-danger btn-sm" onClick={() => confirm(list.data!.items.some((w) => w.parentId === d.id) ? `Revoke ${d.name} and its watch?` : `Revoke ${d.name}?`) && a.run(async () => { await api(`/devices/${d.id}`, { method: "DELETE" }); await list.reload(); })}>Revoke</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
    </div>
  );
}

/* ---------------------------------------------------------------- Passkeys & sessions */
interface Passkey { id: string; name: string; createdAt: number; lastUsedAt: number | null }
interface Sess { id: string; createdAt: number; lastSeenAt: number; userAgent: string | null; ip: string | null; current: boolean }

export function Security() {
  const keys = useApi<{ items: Passkey[] }>("/auth/passkeys");
  const sessions = useApi<{ items: Sess[] }>("/auth/sessions");
  const [name, setName] = useState("");
  const a = useAction();
  const add = () =>
    a.run(async () => {
      const { options, challengeId } = await api<{ options: Parameters<typeof startRegistration>[0]["optionsJSON"]; challengeId: string }>("/auth/passkeys/options", { body: {} });
      const response = await startRegistration({ optionsJSON: options });
      await api("/auth/passkeys", { body: { challengeId, response, name: name || "Passkey" } });
      setName("");
      await keys.reload();
    });
  return (
    <div>
      <ErrorNote error={keys.error ?? sessions.error ?? a.err} />
      <Rule label="Passkeys" />
      <table className="dtable">
        <thead><tr><th>Name</th><th>Added</th><th>Last used</th><th /></tr></thead>
        <tbody>
          {keys.data?.items.map((k) => (
            <tr key={k.id}>
              <td>
                <button className="link bg-transparent p-0" onClick={() => { const n = prompt("Rename passkey", k.name); if (n) void a.run(async () => { await api(`/auth/passkeys/${encodeURIComponent(k.id)}`, { method: "PATCH", body: { name: n } }); await keys.reload(); }); }}>{k.name}</button>
              </td>
              <td>{ago(k.createdAt)}</td><td>{ago(k.lastUsedAt)}</td>
              <td className="num"><button className="btn btn-danger btn-sm" disabled={(keys.data?.items.length ?? 0) <= 1} onClick={() => confirm(`Delete the passkey ${k.name}?`) && a.run(async () => { await api(`/auth/passkeys/${encodeURIComponent(k.id)}`, { method: "DELETE" }); await keys.reload(); })}>Delete</button></td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="mt-4 flex flex-wrap items-end gap-3">
        <label className="field">
          <span className="field__label">New passkey name</span>
          <input className="field-input" value={name} maxLength={60} placeholder="e.g. Laptop" onChange={(e) => setName(e.target.value)} />
        </label>
        <button className="btn btn-primary" disabled={a.busy} onClick={add}>Add a passkey</button>
      </div>
      <p className="mt-3 text-sm text-label">Recovery codes live in Pass (Obelisk / obelisk / recovery_codes); each works once.</p>
      <Rule label="Sessions" />
      <table className="dtable">
        <thead><tr><th>Browser</th><th>Address</th><th>Signed in</th><th>Last seen</th><th /></tr></thead>
        <tbody>
          {sessions.data?.items.map((s) => (
            <tr key={s.id}>
              <td className="max-w-xs truncate" title={s.userAgent ?? ""}>{s.userAgent?.slice(0, 60) ?? "–"} {s.current ? <span className="chip chip-accent">this one</span> : null}</td>
              <td className="font-mono text-xs">{s.ip ?? "–"}</td><td>{ago(s.createdAt)}</td><td>{ago(s.lastSeenAt)}</td>
              <td className="num">
                {s.current ? (
                  <button className="btn btn-secondary btn-sm" onClick={() => a.run(async () => { await api("/auth/logout", { body: {} }); window.location.assign("/login"); })}>Sign out</button>
                ) : (
                  <button className="btn btn-danger btn-sm" onClick={() => a.run(async () => { await api(`/auth/sessions/${s.id}`, { method: "DELETE" }); await sessions.reload(); })}>Revoke</button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/* ---------------------------------------------------------------- Backups */
interface Run { id: number; status: string; input: string | null; error: string | null; createdAt: number; finishedAt: number | null }

export function Backups() {
  const b = useApi<{ runs: Run[]; scheduled?: Record<string, { result: string; detail: string; at: string }> }>("/settings/backups");
  const a = useAction();
  return (
    <div>
      <ErrorNote error={b.error ?? a.err} />
      <p className="reading text-sm text-paper">Nightly 03:15: app data (configs and database copies) with restic. Weekly (Sat): the music library with restic, plus a repository check. Sundays the R420 also takes a vzdump of the whole VM. Both restic sets are copied off-site daily. Downloaded films and shows are protected by SnapRAID, not by backups.</p>
      <div className="actions my-4">
        <button className="btn btn-primary" disabled={a.busy} onClick={() => a.run(async () => { await api("/settings/backups", { body: { kind: "nightly" } }); await b.reload(); })}>Run nightly backup now</button>
        <button className="btn btn-secondary" disabled={a.busy} onClick={() => a.run(async () => { await api("/settings/backups", { body: { kind: "weekly" } }); await b.reload(); })}>Run weekly backup now</button>
      </div>
      {b.data?.scheduled && Object.keys(b.data.scheduled).length ? (
        <table className="dtable mb-6">
          <thead><tr><th>Scheduled</th><th>Result</th><th>Last run</th></tr></thead>
          <tbody>{Object.entries(b.data.scheduled).map(([k, v]) => <tr key={k}><td>{k}</td><td><span className={`chip ${v.result === "ok" ? "chip-ok" : "chip-danger"}`}>{v.result}</span><div className="font-mono text-xs">{v.detail}</div></td><td>{ago(Date.parse(v.at))}</td></tr>)}</tbody>
        </table>
      ) : null}
      {b.loading ? <Loading /> : null}
      {b.data && !b.data.runs.length ? <Empty title="No manual runs yet">Runs started with the buttons above show up here.</Empty> : null}
      {b.data?.runs.length ? (
        <table className="dtable">
          <thead><tr><th>Kind</th><th>Status</th><th>Started</th><th>Finished</th></tr></thead>
          <tbody>{b.data.runs.map((r) => <tr key={r.id}><td>{r.input}</td><td><span className={`chip ${r.status === "failed" ? "chip-danger" : r.status === "done" ? "chip-ok" : "chip-accent"}`}>{r.status}</span>{r.error ? <div className="text-xs text-danger">{r.error}</div> : null}</td><td>{ago(r.createdAt)}</td><td>{r.finishedAt ? ago(r.finishedAt) : "–"}</td></tr>)}</tbody>
        </table>
      ) : null}
    </div>
  );
}

/* ---------------------------------------------------------------- Services */
interface Svc { name: string; state: string | null; health: string | null; image: string | null; status: string | null; update: string | null }
interface Step { step: string; status: string; detail: string | null; changed: number; at: number }

export function Services() {
  const s = useApi<{ services: Svc[]; provision: Step[]; workerVersion: string | null }>("/settings/services");
  const a = useAction();
  return (
    <div>
      <ErrorNote error={s.error ?? a.err} what="The worker" />
      {s.loading ? <Loading /> : null}
      <Rule label="Containers" />
      {s.data && !s.data.services.length ? <p className="text-label">No container status yet.</p> : null}
      {s.data?.services.length ? (
        <table className="dtable">
          <thead><tr><th>Service</th><th>State</th><th>Image</th></tr></thead>
          <tbody>
            {s.data.services.map((c) => (
              <tr key={c.name}>
                <td>{c.name}</td>
                <td><span className={`chip ${(c.state === "running" && c.health !== "unhealthy") || c.state === "completed" ? "chip-ok" : "chip-danger"}`}>{c.health ? `${c.state} · ${c.health}` : c.state}</span></td>
                <td className="font-mono text-xs">{c.image}{c.update ? <span className="badge ml-2" title="A newer tag exists. Update deliberately: see the runbook.">update: {c.update}</span> : null}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
      <Rule label="Provisioning" />
      <div className="actions mb-4">
        <button className="btn btn-secondary" disabled={a.busy} onClick={() => a.run(async () => { await api("/settings/services/provision", { body: {} }); await s.reload(); })}>{a.busy ? "Running…" : "Run provisioner again"}</button>
      </div>
      {s.data?.provision.length ? (
        <table className="dtable">
          <thead><tr><th>Step</th><th>Status</th><th>Detail</th><th>When</th></tr></thead>
          <tbody>{s.data.provision.map((p) => <tr key={p.step}><td className="font-mono text-xs">{p.step}</td><td><span className={`chip ${p.status === "ok" || p.status === "done" ? "chip-ok" : p.status === "failed" || p.status === "error" ? "chip-danger" : ""}`}>{p.status}{p.changed ? " · changed" : ""}</span></td><td className="text-sm text-paper">{p.detail}</td><td>{ago(p.at)}</td></tr>)}</tbody>
        </table>
      ) : <p className="text-label">The provisioner hasn&apos;t run yet.</p>}
      {s.data?.workerVersion ? <p className="mt-4 font-mono text-xs text-label">worker {s.data.workerVersion}</p> : null}
    </div>
  );
}
