"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, type ReactNode } from "react";
import { api, refreshAll, useApi } from "@/lib/api";
import { ROLE_LABEL } from "@/lib/constants";
import { fmtAt, Modal } from "@/components/ui";
import { MeContext } from "@/components/me";

export default function AppLayout({ children }: { children: ReactNode }) {
  const { data: me } = useApi("me");
  const path = usePathname();
  const [reset, setReset] = useState(false), [msg, setMsg] = useState("");
  if (!me) return <p role="status" className="p-8 text-mute">Loading Custody…</p>;
  const role = me.user.role;
  const nav: [string, string, number?][] = [
    ["/overview", "Overview"], ["/requests", role === "REQUESTER" ? "My requests" : "Requests & approvals", me.inbox], ["/loans", "Loans"],
    ...(role !== "REQUESTER" ? [["/inventory", "Inventory"] as [string, string]] : []),
    ...(role === "TOOL_ADMIN" || role === "SECURITY" ? [["/governance", "Checks & rules"] as [string, string], ["/audit", "Audit log"] as [string, string]] : []),
    ["/notifications", "Notifications", me.unread],
  ];
  const demo = async (p: string, body: unknown, done: string) => { try { await api(p, "POST", body); setMsg(done); refreshAll(); setTimeout(() => setMsg(""), 3000); } catch (e) { setMsg((e as Error).message); } };
  return (
    <MeContext.Provider value={me}>
      <div className="min-h-screen lg:grid lg:grid-cols-[224px_minmax(0,1fr)]">
        <nav aria-label="Main" className="flex items-center gap-1 overflow-x-auto bg-nav px-3 py-3 text-sm text-slate-300 lg:sticky lg:top-0 lg:h-screen lg:flex-col lg:items-stretch">
          <Link href="/overview" className="px-2 pr-4 text-lg font-semibold text-white lg:pt-2 lg:pb-5">Custody</Link>
          {nav.map(([href, label, n]) => (
            <Link key={href} href={href} aria-current={path.startsWith(href) ? "page" : undefined} className={`flex shrink-0 items-center justify-between gap-2 rounded-lg px-3 py-2 transition hover:bg-white/10 ${path.startsWith(href) ? "bg-white/10 text-white" : ""}`}>
              {label}{!!n && <span className="rounded-full bg-white px-1.5 text-xs font-semibold text-nav">{n}</span>}
            </Link>))}
          <div className="ml-auto shrink-0 px-2 lg:mt-auto lg:ml-0 lg:border-t lg:border-white/10 lg:pt-4">
            <p className="font-medium text-white">{me.user.name}</p><p className="text-xs">{ROLE_LABEL[role]} · {me.user.team}</p>
            <button className="mt-2 cursor-pointer text-xs underline" onClick={async () => { await api("auth/logout", "POST"); location.href = "/login"; }}>Sign out</button>
          </div>
        </nav>
        <div>
          {me.demo && (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-line bg-white px-5 py-2 text-xs text-mute lg:px-8">
              <span className="font-medium text-amber-700">DEMO</span><span>Demo time <b className="text-ink">{fmtAt(me.now)} 2026</b></span>
              {([[10, "+10 min"], [120, "+2 hours"], [1440, "+1 day"], [43200, "+30 days"]] as const).map(([m, l]) => <button key={m} className="btn !min-h-7 !px-2 !py-0 !text-xs" onClick={() => demo("demo/clock", { minutes: m }, `Clock moved ${l}`)}>{l}</button>)}
              <label className="flex items-center gap-1"><input type="checkbox" checked={me.failNext} onChange={(e) => demo("demo/fail-next", { on: e.target.checked }, e.target.checked ? "The next key creation will fail" : "Failure switched off")} />Fail next issuance</label>
              <span role="status" className="text-emerald-700">{msg}</span>
              <button className="btn btn-danger ml-auto !min-h-7 !px-2 !py-0 !text-xs" onClick={() => setReset(true)}>Reset demo</button>
            </div>
          )}
          <main className="fade mx-auto max-w-6xl px-5 py-7 lg:px-8" key={path}>{children}</main>
        </div>
      </div>
      <Modal open={reset} onClose={() => setReset(false)} title="Reset the demo?">
        <p className="text-sm">Every request, loan, decision, notification and audit event you created is removed. The 32 keys and 4 requests from the workbook come back.</p>
        <div className="mt-5 flex justify-end gap-2"><button className="btn" onClick={() => setReset(false)}>Keep my data</button><button className="btn btn-primary" onClick={async () => { await api("demo/reset", "POST"); location.href = "/overview"; }}>Reset</button></div>
      </Modal>
    </MeContext.Provider>
  );
}
