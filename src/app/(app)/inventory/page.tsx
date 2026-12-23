"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { useApi } from "@/lib/api";
import { Card, Empty, fmtDate, Head, Loading, Risk, Status, Tag } from "@/components/ui";

function Inventory() {
  const sp = useSearchParams(), router = useRouter();
  const { data, error } = useApi(`inventory?${sp.toString()}`, 6000);
  const go = (patch: Record<string, string>) => { const q = new URLSearchParams(sp.toString()); for (const [k, v] of Object.entries(patch)) v ? q.set(k, v) : q.delete(k); if (!("page" in patch)) q.delete("page"); router.replace(`/inventory?${q}`, { scroll: false }); };
  if (!data) return <Loading error={error} />;
  const view = sp.get("view") ?? "all";
  const th = (key: string, label: string) => <th aria-sort={sp.get("sort") === key ? (sp.get("dir") === "desc" ? "descending" : "ascending") : undefined}><button className="cursor-pointer" onClick={() => go({ sort: key, dir: sp.get("sort") === key && sp.get("dir") !== "desc" ? "desc" : "asc" })}>{label}{sp.get("sort") === key ? (sp.get("dir") === "desc" ? " ↓" : " ↑") : ""}</button></th>;
  const filter = (k: string, label: string, options: string[][]) => <select aria-label={label} className="input !w-auto" value={sp.get(k) ?? ""} onChange={(e) => go({ [k]: e.target.value })}><option value="">{label}</option>{options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>;
  return <><Head title="Inventory" sub="Source values come from the workbook. Missing facts stay marked Unknown."><a className="btn" href={`/api/inventory/export?${sp.toString()}`}>Export CSV</a></Head>
    <div className="mb-3 flex flex-wrap gap-2">{data.views.map((v: any) => <button key={v.key} className={`btn ${view === v.key ? "btn-primary" : ""}`} onClick={() => go({ view: v.key === "all" ? "" : v.key })}>{v.label}<span className="tabular-nums opacity-70">{v.count}</span></button>)}</div>
    <div className="mb-3 flex flex-wrap gap-2"><input aria-label="Search" className="input max-w-xs" placeholder="Search key, system, person…" defaultValue={sp.get("q") ?? ""} onChange={(e) => go({ q: e.target.value })} />{filter("tool", "All tools", data.tools.map((t: string) => [t, t]))}{filter("access", "All access", [["READ", "Read"], ["POST", "Post"], ["WRITE", "Write"], ["ADMIN", "Admin"]])}{filter("risk", "All risk", [["LOW", "Low"], ["MEDIUM", "Medium"], ["HIGH", "High"]])}{filter("status", "All statuses", [["ACTIVE", "Active"], ["SUSPENDED", "Suspended"], ["REVOKED", "Turned off"], ["EXPIRED", "Expired"]])}</div>
    <Card>{data.rows.length ? <div className="overflow-x-auto"><table><thead><tr>{th("keyId", "Key")}{th("connects", "Connects")}{th("accessLevel", "Access")}{th("borrower", "Borrower")}<th>Purpose</th>{th("riskLevel", "Risk")}{th("lastUsedAt", "Last used")}{th("status", "Status")}</tr></thead><tbody>{data.rows.map((c: any) => <tr key={c.keyId} className="hover:bg-soft"><td><Link className="font-medium whitespace-nowrap text-brand" href={`/credentials/${c.keyId}`}>{c.keyId}</Link>{c.critical && <div><Tag tone="red">Critical</Tag></div>}</td><td className="min-w-52">{c.connects}<div className="text-xs text-mute">{c.capability} · created by {c.creator}{c.creatorEmployed === false ? " (left)" : ""}</div></td><td>{c.accessLevel[0] + c.accessLevel.slice(1).toLowerCase()}</td><td>{c.borrower ?? <Tag tone="red">None</Tag>}</td><td>{c.purpose ?? <span className="text-mute">Unknown</span>}</td><td><Risk level={c.riskLevel} /></td><td className="whitespace-nowrap">{c.lastUsedAt ? fmtDate(c.lastUsedAt) : "Unknown"}</td><td><Status state={c.status} /></td></tr>)}</tbody></table></div> : <Empty>No credentials match these filters.</Empty>}
      <div className="mt-3 flex items-center justify-between text-sm text-mute"><span>{data.total} credential{data.total === 1 ? "" : "s"}</span><span className="flex items-center gap-2"><button className="btn" disabled={data.page <= 1} onClick={() => go({ page: String(data.page - 1) })}>Previous</button>Page {data.page} of {data.pages}<button className="btn" disabled={data.page >= data.pages} onClick={() => go({ page: String(data.page + 1) })}>Next</button></span></div></Card></>;
}
export default function Page() { return <Suspense><Inventory /></Suspense>; }
