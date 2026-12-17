"use client";
import { useEffect, useState } from "react";
import { Empty, ErrorNote, Loading, Rule } from "@/components/ui";
import { VpnBadge } from "@/components/VpnBadge";
import { api, ApiError, useApi } from "@/lib/client";
import type { VpnState } from "@/lib/types";

interface Indexer { id: number; name: string; protocol: string | null; enabled: boolean; privacy: string | null; definition: string | null }
interface SourcesData { indexers: Indexer[]; soulseek: { state: string | null; health: string | null; status: string | null; loggedIn?: boolean | null; network?: string | null } | null; vpn: VpnState | null }
interface Def { definition: string; name: string; protocol: string | null; privacy: string | null; description: string | null }
interface Field { name: string; label: string; type: string; value: unknown; help: string | null; advanced: boolean; secret: boolean; options: { value: unknown; name: string }[] | null }

function AddSource({ onAdded }: { onAdded: () => void }) {
  const [q, setQ] = useState("");
  const [query, setQuery] = useState("");
  const [def, setDef] = useState<string | null>(null);
  const [values, setValues] = useState<Record<string, unknown>>({});
  const [name, setName] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setQuery(q.trim()), 300);
    return () => clearTimeout(t);
  }, [q]);
  const list = useApi<{ items: Def[]; total: number }>(def ? null : `/settings/sources/schema?q=${encodeURIComponent(query)}`);
  const schema = useApi<Def & { fields: Field[] }>(def ? `/settings/sources/schema/${encodeURIComponent(def)}` : null);
  useEffect(() => {
    if (schema.data) {
      setValues(Object.fromEntries(schema.data.fields.map((f) => [f.name, f.value])));
      setName(schema.data.name);
    }
  }, [schema.data]);

  async function run(kind: "test" | "save") {
    if (!def) return;
    setBusy(true);
    setMsg(null);
    try {
      if (kind === "test") {
        const r = await api<{ ok: boolean; errors?: string[] }>("/settings/sources/test", { body: { definition: def, name, fields: values } });
        setMsg(r.ok ? { ok: true, text: "The source answered. Save it to use it." } : { ok: false, text: r.errors?.join(" ") || "The test failed." });
      } else {
        await api("/settings/sources", { body: { definition: def, name, fields: values } });
        setDef(null);
        onAdded();
      }
    } catch (e) {
      setMsg({ ok: false, text: e instanceof ApiError ? e.message : "That didn't work." });
    } finally {
      setBusy(false);
    }
  }

  if (!def) {
    return (
      <div className="grid gap-3">
        <input className="field-input max-w-md" type="search" placeholder="Find a source type (indexer, tracker, Usenet indexer)" aria-label="Find a source type" value={q} onChange={(e) => setQ(e.target.value)} />
        <ErrorNote error={list.error} what="Prowlarr" />
        {list.loading ? <Loading /> : null}
        <ul className="list m-0 max-h-96 list-none overflow-auto p-0">
          {list.data?.items.map((d) => (
            <li key={d.definition}>
              <button className="row-btn" onClick={() => setDef(d.definition)}>
                <span className="flex-1">{d.name}</span>
                <span className="font-mono text-xs uppercase text-label">
                  {d.protocol} {d.privacy ? `· ${d.privacy}` : ""}
                </span>
              </button>
            </li>
          ))}
        </ul>
        {list.data && list.data.total > list.data.items.length ? <p className="text-sm text-label">Showing {list.data.items.length} of {list.data.total}; type to narrow.</p> : null}
      </div>
    );
  }
  const fields = schema.data?.fields ?? [];
  return (
    <form className="form" onSubmit={(e) => { e.preventDefault(); void run("save"); }}>
      <div className="flex items-center justify-between">
        <h3 className="h3 m-0">{schema.data?.name ?? def}</h3>
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => setDef(null)}>
          Back
        </button>
      </div>
      {schema.data?.description ? <p className="text-sm text-paper">{schema.data.description}</p> : null}
      {schema.loading ? <Loading /> : null}
      <div className="field">
        <label className="field__label" htmlFor="src-name">Name</label>
        <input id="src-name" className="field-input" value={name} onChange={(e) => setName(e.target.value)} />
      </div>
      {fields.filter((f) => showAdvanced || !f.advanced).map((f) => {
        const id = `f-${f.name}`;
        const v = values[f.name];
        const set = (x: unknown) => setValues((s) => ({ ...s, [f.name]: x }));
        if (f.type === "info") return <p key={f.name} className="field__hint">{f.help ?? f.label}</p>;
        if (f.type === "checkbox")
          return (
            <label key={f.name} className="check">
              <input type="checkbox" checked={!!v} onChange={(e) => set(e.target.checked)} />
              <span>{f.label}</span>
            </label>
          );
        return (
          <div key={f.name} className="field">
            <label className="field__label" htmlFor={id}>{f.label}</label>
            {f.options ? (
              <select id={id} className="field-input" value={String(v ?? "")} onChange={(e) => set(f.options!.find((o) => String(o.value) === e.target.value)?.value ?? e.target.value)}>
                {f.options.map((o) => (
                  <option key={String(o.value)} value={String(o.value)}>{o.name}</option>
                ))}
              </select>
            ) : (
              <input id={id} className="field-input" type={f.secret ? "password" : f.type === "number" ? "number" : "text"} autoComplete="off" value={v == null ? "" : String(v)} onChange={(e) => set(f.type === "number" ? Number(e.target.value) : e.target.value)} />
            )}
            {f.help ? <p className="field__hint">{f.help}</p> : null}
          </div>
        );
      })}
      {fields.some((f) => f.advanced) ? (
        <label className="check">
          <input type="checkbox" checked={showAdvanced} onChange={(e) => setShowAdvanced(e.target.checked)} />
          <span>Show advanced fields</span>
        </label>
      ) : null}
      {msg ? <p className={msg.ok ? "text-ok" : "form-summary"} role="status">{msg.text}</p> : null}
      <div className="actions">
        <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => run("test")}>Test</button>
        <button className="btn btn-primary" disabled={busy}>Save source</button>
      </div>
    </form>
  );
}

export function Sources() {
  const s = useApi<SourcesData>("/settings/sources");
  const [adding, setAdding] = useState(false);
  const [err, setErr] = useState<ApiError | null>(null);
  const [vpnBusy, setVpnBusy] = useState(false);
  async function remove(i: Indexer) {
    if (!confirm(`Remove the source “${i.name}”?`)) return;
    try {
      await api(`/settings/sources/${i.id}`, { method: "DELETE" });
      void s.reload();
    } catch (e) {
      setErr(e instanceof ApiError ? e : new ApiError(0, "That didn't work."));
    }
  }
  async function vpn(on: boolean) {
    setVpnBusy(true);
    setErr(null);
    try {
      await api("/settings/vpn", { body: { on } });
      void s.reload();
    } catch (e) {
      setErr(e instanceof ApiError ? e : new ApiError(0, "That didn't work."));
    } finally {
      setVpnBusy(false);
    }
  }
  const d = s.data;
  return (
    <div className="grid gap-2">
      <ErrorNote error={s.error ?? err} what="Prowlarr" />
      <Rule label="Indexers" />
      <p className="reading text-sm text-paper">
        Obelisk comes with no sources. Add the indexers you use here (through Prowlarr); Radarr, Sonarr and Lidarr pick them up automatically. Your own discs and the
        Import folder always work without any.
      </p>
      {s.loading && !d ? <Loading /> : null}
      {d && !d.indexers.length && !adding ? <Empty title="No sources yet">Add one to let Get find releases.</Empty> : null}
      {d?.indexers.length ? (
        <table className="dtable">
          <thead>
            <tr><th>Name</th><th>Type</th><th>State</th><th /></tr>
          </thead>
          <tbody>
            {d.indexers.map((i) => (
              <tr key={i.id}>
                <td>{i.name}</td>
                <td className="font-mono text-xs uppercase">{i.protocol} {i.privacy ? `· ${i.privacy}` : ""}</td>
                <td><span className={`chip ${i.enabled ? "chip-ok" : ""}`}>{i.enabled ? "on" : "off"}</span></td>
                <td className="num"><button className="btn btn-danger btn-sm" onClick={() => remove(i)}>Remove</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
      <div className="mt-4">
        {adding ? <AddSource onAdded={() => { setAdding(false); void s.reload(); }} /> : <button className="btn btn-primary" onClick={() => setAdding(true)}>Add a source</button>}
      </div>
      <Rule label="Soulseek" />
      <p className="text-paper">
        {d?.soulseek ? `slskd is ${d.soulseek.state ?? "unknown"}${d.soulseek.health ? ` (${d.soulseek.health})` : ""}; ${d.soulseek.loggedIn ? "signed in to the Soulseek network" : d.soulseek.loggedIn === false ? `not signed in to the Soulseek network (${d.soulseek.network ?? "unknown"})` : "network state unknown"}. Lidarr searches Soulseek for albums through Tubifarry.` : "slskd state unknown."}
      </p>
      <Rule label="VPN" />
      <div className="flex flex-wrap items-center gap-4">
        <VpnBadge vpn={d?.vpn} />
        {d?.vpn ? (
          d.vpn.on ? (
            <button className="btn btn-secondary btn-sm" disabled={vpnBusy} onClick={() => vpn(false)}>{vpnBusy ? "Switching…" : "Turn VPN off"}</button>
          ) : (
            <button className="btn btn-primary btn-sm" disabled={vpnBusy || !d.vpn.configured} onClick={() => vpn(true)}>{vpnBusy ? "Switching… (about a minute)" : "Route downloads through VPN"}</button>
          )
        ) : null}
      </div>
      {d?.vpn && !d.vpn.configured ? <p className="text-sm text-label">ProtonVPN isn&apos;t configured: add the WireGuard key to the server&apos;s environment first.</p> : null}
    </div>
  );
}
