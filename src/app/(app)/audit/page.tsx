"use client";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { useApi } from "@/lib/api";
import { Card, Empty, fmtAt, Head, Loading } from "@/components/ui";

function Audit() {
  const sp = useSearchParams(), router = useRouter();
  const { data, error } = useApi(`audit?${sp.toString()}`, 5000);
  const go = (k: string, v: string) => { const q = new URLSearchParams(sp.toString()); v ? q.set(k, v) : q.delete(k); if (k !== "page") q.delete("page"); router.replace(`/audit?${q}`, { scroll: false }); };
  if (!data) return <Loading error={error} />;
  return <><Head title="Audit log" sub="Written by the server with every change. Entries can't be edited or deleted one by one." />
    <div className="mb-3 flex flex-wrap gap-2"><input aria-label="Search" className="input max-w-xs" placeholder="Actor, action, key…" defaultValue={sp.get("q") ?? ""} onChange={(e) => go("q", e.target.value)} /><select aria-label="Category" className="input !w-auto" value={sp.get("category") ?? ""} onChange={(e) => go("category", e.target.value)}><option value="">All events</option><option value="security">Security events</option><option value="workflow">Workflow</option></select></div>
    <Card>{data.rows.length ? <div className="overflow-x-auto"><table><thead><tr><th>Time</th><th>Actor</th><th>Action</th><th>Subject</th><th>State</th><th>Reason</th></tr></thead><tbody>{data.rows.map((e: any) => <tr key={e.id}><td className="whitespace-nowrap">{fmtAt(e.at)}</td><td>{e.actorName}<div className="text-xs text-mute">{e.role}</div></td><td>{e.action}{e.simulated && <span className="text-xs text-mute"> (simulated)</span>}</td><td className="whitespace-nowrap">{e.subjectId}</td><td className="text-xs">{e.previousState || e.newState ? `${e.previousState ?? "—"} → ${e.newState ?? "—"}` : "—"}</td><td className="max-w-xs">{e.reason ?? "—"}</td></tr>)}</tbody></table></div> : <Empty>No events match.</Empty>}
      <div className="mt-3 flex items-center justify-between text-sm text-mute"><span>{data.total} events</span><span className="flex items-center gap-2"><button className="btn" disabled={data.page <= 1} onClick={() => go("page", String(data.page - 1))}>Newer</button>Page {data.page} of {data.pages}<button className="btn" disabled={data.page >= data.pages} onClick={() => go("page", String(data.page + 1))}>Older</button></span></div></Card></>;
}
export default function Page() { return <Suspense><Audit /></Suspense>; }
