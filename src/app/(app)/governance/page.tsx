"use client";
import Link from "next/link";
import { useState } from "react";
import { api, refreshAll, useApi } from "@/lib/api";
import { PERMISSIONS } from "@/lib/constants";
import { Card, Field, fmtDate, Head, Loading, Tag } from "@/components/ui";

export default function Governance() {
  const { data, error } = useApi("governance");
  const { data: meta } = useApi("meta", 60_000);
  const [v, setV] = useState<any>({ toolId: "", connects: "", capability: "", accessLevel: "READ", teamId: "" });
  const [leaver, setLeaver] = useState(""), [msg, setMsg] = useState(""), [err, setErr] = useState("");
  if (!data) return <Loading error={error} />;
  const run = async (path: string, body: unknown, done: string) => { setErr(""); setMsg(""); try { await api(path, "POST", body); setMsg(done); refreshAll(); return true; } catch (e) { setErr((e as Error).message); return false; } };
  const set = (k: string) => (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value });
  const select = (k: string, label: string, options: [string, string][]) => <Field label={label}><select className="input" value={v[k]} onChange={set(k)}><option value="">Choose one</option>{options.map(([x, l]) => <option key={x} value={x}>{l}</option>)}</select></Field>;
  return <div className="space-y-6">
    <Head title="Checks and rules" sub="The monthly key check, what is approved in advance, and people who leave." />
    {msg && <p role="status" className="text-sm text-emerald-700">{msg}</p>}{err && <p role="alert" className="text-sm text-red-600">{err}</p>}
    <Card title="Monthly check of each tool’s key list">
      <p className="mb-3 text-sm text-mute">Compare the key list inside each tool with the inventory, by hand. Record anything that never had a request, then mark the tool checked.</p>
      {data.tools.map((t: any) => <div key={t.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-line py-2 text-sm">
        <span><b>{t.name}</b> <span className="text-mute">{t.lastCheckedAt ? `checked ${fmtDate(t.lastCheckedAt)}` : "not checked yet"}</span> {t.due && <Tag tone="amber">Due</Tag>}{t.found.map((f: any) => <Link key={f.keyId} className="ml-2 text-brand" href={`/credentials/${f.keyId}`}>{f.keyId} {f.connects}</Link>)}</span>
        <button className="btn" onClick={() => run("governance/checked", { toolId: t.id }, `${t.name} marked checked.`)}>Mark checked</button></div>)}
      <div className="mt-4 border-t border-line pt-4"><p className="mb-2 text-sm font-medium">Record a key with no request</p>
        <div className="grid gap-3 sm:grid-cols-2">{select("toolId", "Tool", data.tools.map((t: any) => [t.id, t.name]))}{select("teamId", "Team", (meta?.teams ?? []).map((t: any) => [t.id, t.name]))}
          <Field label="Name or what it connects"><input className="input" value={v.connects} onChange={set("connects")} /></Field><Field label="What it can do"><input className="input" value={v.capability} onChange={set("capability")} /></Field>
          {select("accessLevel", "Access", Object.entries(PERMISSIONS))}</div>
        <button className="btn btn-primary mt-3" onClick={async () => { if (await run("governance/found", v, "Recorded. The manager and Security were told.")) setV({ ...v, connects: "", capability: "" }); }}>Record found key</button></div>
    </Card>
    <Card title="Agreed in advance">
      <p className="mb-3 text-sm text-mute">A request is approved automatically only if it is low risk and matches one of these with automatic approval on. {data.canSetRules ? "" : "Only Security can change them."}</p>
      {data.rules.map((r: any) => <label key={r.key} className="flex items-center justify-between gap-3 border-t border-line py-2 text-sm"><span><b>{r.name}</b> <span className="text-mute">up to {r.maxDays} days</span></span>
        <span className="flex items-center gap-2">Automatic<input type="checkbox" checked={r.autoApprove} disabled={!data.canSetRules} onChange={(e) => run("governance/rule", { key: r.key, autoApprove: e.target.checked }, "Rule saved.")} /></span></label>)}
    </Card>
    {data.canSetRules && <Card title="Someone is leaving">
      <p className="mb-3 text-sm text-mute">Their keys keep working. Each manager gets 14 days to name a new borrower.</p>
      <div className="flex flex-wrap gap-2"><select aria-label="Person leaving" className="input max-w-xs" value={leaver} onChange={(e) => setLeaver(e.target.value)}><option value="">Choose a person</option>{data.people.map((p: any) => <option key={p.id} value={p.id}>{p.name} · {p.team}</option>)}</select>
        <button className="btn btn-danger" disabled={!leaver} onClick={async () => { if (await run("governance/left", { userId: leaver }, "Marked as left. Managers were told.")) setLeaver(""); }}>Mark as left</button></div>
    </Card>}
  </div>;
}
