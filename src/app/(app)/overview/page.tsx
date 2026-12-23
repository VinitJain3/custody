"use client";
import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { api, useApi } from "@/lib/api";
import { Card, Empty, fmtAt, fmtDate, Head, Loading, Status } from "@/components/ui";
import { RequestTable } from "@/components/RequestTable";
import { NewRequest } from "@/components/NewRequest";
import { useMe } from "@/components/me";

function Metrics({ items }: { items: any[] }) {
  return <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4">{items.map((m) => (
    <Link key={m.label} href={m.href} className="card !p-4 transition hover:border-brand">
      <p className="text-xs text-mute">{m.label}</p><p className={`mt-1 text-2xl font-semibold tabular-nums ${m.value && m.tone === "bad" ? "text-red-600" : m.value && m.tone === "warn" ? "text-amber-700" : ""}`}>{m.value}</p>
    </Link>))}</div>;
}

function Picks({ picks }: { picks: any[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState("");
  const open = async (p: any) => { setBusy(p.resourceKey); const id = p.requestId ?? (await api("requests", "POST", { resourceKey: p.resourceKey })).id; router.push(`/requests/${id}`); };
  return <Card title="What do you need?"><div className="grid gap-3 md:grid-cols-2">{picks.map((p) => (
    <button key={p.resourceKey} className="rounded-lg border border-line p-3 text-left transition hover:border-brand disabled:opacity-60" disabled={!!busy} onClick={() => open(p)}>
      <b className="block text-sm">{p.label}</b><span className="block text-xs text-mute">{p.tool} · {p.from}</span><span className="text-xs text-brand">{p.approval}</span>
    </button>))}</div></Card>;
}

const Todo = ({ title, items }: { title: string; items: { key: string; label: string; href: string; action: string }[] }) => !items.length ? null : <Card title={title}>{items.map((i) => (
  <div key={i.key} className="flex items-center justify-between gap-3 border-b border-line py-2 text-sm last:border-0"><span>{i.label}</span><Link className="btn" href={i.href}>{i.action}</Link></div>))}</Card>;

export default function Overview() {
  const me = useMe();
  const { data, error } = useApi("dashboard");
  if (!data) return <Loading error={error} />;
  const role = me.user.role;
  return (
    <div className="space-y-6">
      <Head title={`Hello, ${me.user.name.split(" ")[0]}`} sub={role === "REQUESTER" ? "Borrow a key for your work, and see where each request stands." : "What needs you, and what is at risk."}><NewRequest /></Head>
      <Todo title="Asked to share" items={data.shares.map((s: any) => ({ key: s.id, label: `${s.who} would like to use your ${s.output}`, href: `/requests/${s.id}`, action: "Answer" }))} />
      <Todo title="Reviews waiting" items={data.reviews.map((c: any) => ({ key: c.keyId, label: `${c.keyId} ${c.connects}`, href: `/credentials/${c.keyId}`, action: "Decide" }))} />
      {!!data.numbers.length && <Card title="Is it working?"><div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">{data.numbers.map((m: any) => <div key={m.label} className="rounded-lg border border-line p-3"><p className="text-xs text-mute">{m.label}</p><p className={`mt-1 text-xl font-semibold ${m.bad ? "text-red-600" : ""}`}>{m.value}</p><p className="text-xs text-mute">{m.target}</p></div>)}</div></Card>}
      {(role === "TOOL_ADMIN" || role === "SECURITY") && <Metrics items={data.metrics} />}
      <Todo title={`Keys that can change things and have no borrower (${data.ownerless.length})`} items={data.ownerless.map((c: any) => ({ key: c.keyId, label: `${c.keyId} ${c.connects}${c.critical ? " · critical" : ""}`, href: `/credentials/${c.keyId}`, action: "Sort out" }))} />
      {role !== "REQUESTER" && <><Metrics items={data.approver} /><Card title="Awaiting my decision"><RequestTable rows={data.inbox} empty="Nothing is waiting for you. Low-risk requests never come here." /></Card></>}
      {role === "REQUESTER" && !!data.picks.length && <Picks picks={data.picks} />}
      {!!data.attention.length && <Card title="Keys that need an owner">{data.attention.map((a: any) => (
        <div key={a.keyId} className="flex items-center justify-between gap-3 border-b border-line py-2 text-sm last:border-0"><span><b>{a.keyId}</b> {a.connects}</span><Link className="btn" href={`/credentials/${a.keyId}`}>{a.pending ? "Answer" : "Claim it"}</Link></div>))}</Card>}
      {role === "MANAGER" && <Card title="My team’s requests"><RequestTable rows={data.team} empty="Your team has no requests yet." /></Card>}
      {(role === "REQUESTER" || !!data.own.length) && <Card title="My requests"><RequestTable rows={data.own} empty="You have no requests yet." /></Card>}
      <div className={`grid gap-6 ${role === "REQUESTER" ? "" : "lg:grid-cols-3"}`}>
        <Card title="My loans">{data.loans.length ? data.loans.map((l: any) => (
          <Link key={l.id} href={`/credentials/${l.keyId}`} className="block border-b border-line py-2 text-sm last:border-0"><span className="flex justify-between gap-2"><b>{l.application}</b><Status state={l.status} /></span><span className="text-xs text-mute">Review {fmtDate(l.reviewDate)}</span></Link>)) : <Empty>No loans yet. They appear once a request is approved.</Empty>}</Card>
        {role !== "REQUESTER" && <>
        <Card title="Recent decisions">{data.recent.length ? data.recent.map((r: any) => (
          <Link key={r.id} href={`/requests/${r.id}`} className="flex justify-between gap-2 border-b border-line py-2 text-sm last:border-0"><span>{r.id} · {r.application}</span><Status state={r.state} /></Link>)) : <Empty>No decisions yet.</Empty>}</Card>
        <Card title="Notifications">{data.notifications.length ? data.notifications.map((n: any) => (
          <Link key={n.id} href={n.link} className="block border-b border-line py-2 text-sm last:border-0"><span className={n.read ? "" : "font-semibold"}>{n.title}</span><span className="block text-xs text-mute">{fmtAt(n.createdAt)}</span></Link>)) : <Empty>Nothing new.</Empty>}</Card>
        </>}
      </div>
    </div>
  );
}
