"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { api, ApiError, refreshAll, useApi } from "@/lib/api";
import { PERMISSIONS, REACH, SENSITIVITY } from "@/lib/constants";
import { Banner, Card, Facts, Field, fmtDate, Head, History, Loading, Modal, Risk, Spinner, Status, Tag } from "@/components/ui";

const ACTIONS: [string, string, string][] = [
  ["claim", "Claim this key", "btn-primary"], ["askCreator", "Ask someone to take it on", ""], ["keep", "Keep it", "btn-primary"], ["confirmRun", "Confirm the next run worked", "btn-primary"], ["pauseUnused", "Pause: unused 6 months", ""], ["completeReview", "Complete emergency review", "btn-primary"],
  ["narrow", "Reduce access", ""], ["reassign", "Change borrower", ""], ["replace", "Replace credential", ""], ["suspend", "Suspend", ""], ["resume", "Resume", ""], ["recall", "Recall", ""], ["revoke", "Turn off", "btn-danger"], ["leak", "Report leaked", "btn-danger"],
];

/** Used now and then, so they sit under "More". */
const MORE = ["reassign", "replace", "suspend", "resume", "recall"];

function ActionDialog({ action, data, onClose }: { action: string; data: any; onClose: () => void }) {
  const c = data.credential, d = data.dependencies;
  const { data: meta } = useApi("meta", 60_000);
  const [v, setV] = useState<any>({ reason: "", permission: c.accessLevel, reach: c.reach, turnOffImpact: data.loan?.turnOffImpact ?? c.turnOffImpact ?? "", recallPlan: data.loan?.recallPlan ?? "", rollbackPlan: data.loan?.rollbackPlan ?? "", purpose: c.purpose ?? "" });
  const [error, setError] = useState<ApiError | null>(null), [busy, setBusy] = useState(false);
  const off = action === "revoke" || action === "leak";
  const set = (k: string, x: unknown) => setV((o: any) => ({ ...o, [k]: x }));
  const text = (k: string, label: string) => <Field label={label} error={error?.fields?.[k]}><textarea className="input min-h-16" value={v[k] ?? ""} onChange={(e) => set(k, e.target.value)} /></Field>;
  const pick = (k: string, label: string, options: [any, string][]) => <Field label={label} error={error?.fields?.[k]}><select className="input" value={v[k] ?? ""} onChange={(e) => set(k, k === "durationDays" ? Number(e.target.value) : e.target.value)}>{options.map(([x, l]) => <option key={x} value={x}>{l}</option>)}</select></Field>;
  async function run() {
    setBusy(true); setError(null);
    try { await api(`credentials/${c.keyId}/actions`, "POST", { action, ...v }); refreshAll(); onClose(); }
    catch (e) { setError(e as ApiError); }
    setBusy(false);
  }
  const title = ACTIONS.find((a) => a[0] === action)?.[1] ?? ({ acceptTransfer: "Accept as borrower", declineTransfer: "Decline", completeRecord: "Finish the emergency record" } as any)[action];
  return <Modal open onClose={onClose} title={`${title}: ${c.keyId}`}>
    <div className="space-y-3">
      {off && <><Banner tone="red" title="Check what will stop"><Facts rows={[["Access it has", d.access], ["Could stop", d.stops], ["Output used by", d.output ?? "None recorded"], ["Similar keys", d.related.join("; ") || "None found"]]} /></Banner></>}
      {action === "keep" && <>{text("reason", "Why is it still needed, and what shows it is used?")}{text("turnOffImpact", "What depends on it?")}<p className="hint">Next review in {c.riskLevel === "LOW" ? "12 months" : "90 days"}. To use less access, choose Reduce access instead.</p></>}
      {action === "confirmRun" && <>{text("reason", "What did you check? (optional)")}</>}
      {action === "pauseUnused" && <>{text("reason", "How did you check it isn’t a rare job?")}<label className="flex gap-2 text-sm"><input type="checkbox" checked={!!v.confirm} onChange={(e) => set("confirm", e.target.checked)} />It isn’t a quarterly or yearly job.</label><p className="hint">Paused now, turned off in 14 days. Resume undoes it until then.</p></>}
      {action === "narrow" && <>{pick("permission", "Permission", Object.entries(PERMISSIONS))}{pick("reach", "Reach", Object.entries(REACH).filter(([k]) => k !== "UNKNOWN"))}{text("reason", "Why is this enough?")}<p className="hint">Confirm the next run still works after narrowing.</p></>}
      {action === "reassign" && pick("borrowerId", "New borrower", [["", "Choose someone"], ...(meta?.people.filter((p: any) => p.employed).map((p: any) => [p.id, p.name]) ?? [])])}
      {action === "acceptTransfer" && <><p className="text-sm">You'll be accountable for this key: what it is for, how much it can do, and reviewing it.</p>{!c.purpose && text("purpose", "What is it for?")}{!c.turnOffImpact && text("turnOffImpact", "What stops if it is turned off?")}</>}
      {["suspend", "resume", "replace", "recall"].includes(action) && text("reason", "Reason")}
      {off && <>{text("reason", action === "leak" ? "Where did it leak?" : "Why is it being turned off?")}<label className="flex gap-2 text-sm"><input type="checkbox" checked={!!v.confirm} onChange={(e) => set("confirm", e.target.checked)} />I have checked what will stop.</label>{d.requiresTypedId && <Field label={`Type ${c.keyId} to confirm (${d.critical ? "critical dependency" : "dependencies unknown"})`} error={error?.fields?.typedId}><input className="input" value={v.typedId ?? ""} onChange={(e) => set("typedId", e.target.value)} /></Field>}</>}
      {action === "completeRecord" && <>{text("turnOffImpact", "What stops if it is turned off?")}{text("recallPlan", "How is it turned off?")}{text("rollbackPlan", "How is service restored?")}</>}
      {action === "completeReview" && text("reason", "What did you check?")}
      {error && <p role="alert" className="text-sm text-red-600">{error.message}</p>}
      <div className="flex justify-end gap-2 pt-2"><button className="btn" onClick={onClose}>Cancel</button><button className={`btn ${off ? "btn-danger" : "btn-primary"}`} disabled={busy} onClick={run}>{busy && <Spinner />}{title}</button></div>
    </div>
  </Modal>;
}

export default function CredentialPage() {
  const { id } = useParams<{ id: string }>();
  const { data, error } = useApi(`credentials/${id}`);
  const [action, setAction] = useState("");
  if (!data) return <Loading error={error} />;
  const c = data.credential, l = data.loan, can = data.can;
  const complete = !!l && !(l.emergency && !l.fullRecordAt);
  return <div>
    <Link href="/loans" className="text-sm text-brand">← Loans</Link>
    <div className="mt-2 mb-2 flex flex-wrap items-center gap-2 text-sm text-mute">{c.keyId}{l && <> · {l.publicId}</>}<Status state={l?.status ?? c.status} /><Risk level={c.riskLevel} />{!complete && <Tag tone="amber">Record incomplete</Tag>}{c.source === "CUSTODY" && <Tag>Simulated</Tag>}<span className="flex items-center gap-1"><span className={`size-2 rounded-full ${c.running ? "bg-emerald-500" : "bg-red-400"}`} />{c.running ? "Service running" : "Service stopped"}</span></div>
    <Head title={c.connects} sub={c.purpose ?? "Purpose unknown"}>{ACTIONS.filter(([k]) => can[k] && !MORE.includes(k)).map(([k, label, cls]) => <button key={k} className={`btn ${cls}`} onClick={() => setAction(k)}>{label}</button>)}
      {MORE.some((k) => can[k]) && <details className="relative"><summary className="btn cursor-pointer list-none">More</summary><div className="card absolute right-0 z-10 mt-1 flex w-48 flex-col gap-1 !p-2">{ACTIONS.filter(([k]) => can[k] && MORE.includes(k)).map(([k, label]) => <button key={k} className="btn" onClick={(e) => { e.currentTarget.closest("details")!.open = false; setAction(k); }}>{label}</button>)}</div></details>}</Head>
    <div className="grid gap-6 lg:grid-cols-[1fr_320px]"><div className="min-w-0 space-y-4">
      {c.reviewStage > 0 && <Banner tone={c.reviewStage > 1 ? "red" : "amber"} title={["", "Review due", "No answer for 3 days: the manager has it", "No answer for 7 days: the department head decides by day 14", "Past day 14: a decision is overdue"][c.reviewStage]}>Keep it, reduce its access or end it. It keeps working meanwhile.</Banner>}
      {c.confirmRun && <Banner tone="amber" title="Access was reduced">Confirm the next run still works.</Banner>}
      {c.pauseDueAt && <Banner tone="amber" title={`Paused: unused for 6 months. Turns off on ${fmtDate(c.pauseDueAt)}`}>Resume it if something needs it.</Banner>}
      {!c.borrower && !c.pendingBorrower && c.transferDueAt && <Banner tone="amber" title={`A new borrower is due by ${fmtDate(c.transferDueAt)}`}>The key keeps working meanwhile.</Banner>}
      {can.respondTransfer && <Banner tone="amber" title="You've been asked to be the borrower"><div className="mt-2 flex gap-2"><button className="btn btn-primary" onClick={() => setAction("acceptTransfer")}>Accept</button><button className="btn" onClick={() => setAction("declineTransfer")}>Decline</button></div></Banner>}
      {c.pendingBorrower && !can.respondTransfer && <Banner tone="amber" title={`Waiting for ${c.pendingBorrower} to accept`}>The key keeps working meanwhile.</Banner>}
      {can.completeRecord && <Banner tone="amber" title="Finish this emergency record within 24 hours"><button className="btn btn-primary mt-2" onClick={() => setAction("completeRecord")}>Finish the record</button></Banner>}
      {l?.emergency && <Banner tone={l.reviewDone ? "green" : "red"} title={l.reviewDone ? "Next-day review done" : "Next-day review required"}>{l.reviewDone ? "" : `Due ${fmtDate(l.nextDayReviewAt)}.`}</Banner>}
      <Card title="Two dates, two meanings"><div className="grid gap-3 sm:grid-cols-2"><div className="rounded-lg border border-line p-3"><p className="text-xs text-mute">Loan review date</p><p className="text-lg font-semibold">{c.reviewDate ? fmtDate(c.reviewDate) : "Not set"}</p><p className="text-xs text-mute">Someone confirms it is still needed.</p></div><div className="rounded-lg border border-line p-3"><p className="text-xs text-mute">Credential expiry</p><p className="text-lg font-semibold">{c.expiresAt ? fmtDate(c.expiresAt) : "Not set"}</p><p className="text-xs text-mute">The key itself stops working.</p></div></div></Card>
      <Card title="Record"><Facts rows={[["Borrower", l?.borrower ?? c.borrower ?? <Tag tone="red">None</Tag>], ["Backup", l ? `${l.backupTeam}, led by ${l.lead}` : null], ["Created by", `${c.creator}${c.creatorEmployed === false ? " (no longer at Kestrel)" : ""}`], ["Purpose", c.purpose], ["Tool", `${c.tool} · ${c.environment}`], ["Access limit", l?.accessLimit ?? c.capability], ["Permission", `${PERMISSIONS[c.accessLevel as "READ"]} · ${REACH[c.reach as "ONE"]}`], ["Data", SENSITIVITY[c.sensitivity as "INTERNAL"]], ["Usage evidence", c.lastUsedAt ? `Last used ${fmtDate(c.lastUsedAt)} (from the workbook, not verified)` : "None yet"], ["Source", c.source === "IMPORTED" ? "Imported from the workbook" : "Issued through Custody (simulated)"], ...(c.notice ? [["What to notice", c.notice] as [string, string]] : [])]} /></Card>
      <Card title="What stops if this is turned off?"><Facts rows={[["Stops", c.turnOffImpact], ["Shared output", c.sharedOutput ?? "None recorded"], ["Recall plan", l?.recallPlan], ["Rollback plan", l?.rollbackPlan]]} /></Card>
      {!!data.requests.length && <Card title="Requests and approvals">{data.requests.map((r: any) => <Link key={r.id} href={`/requests/${r.id}`} className="flex justify-between border-b border-line py-2 text-sm last:border-0"><span>{r.id} · {r.type === "RENEWAL" ? "Renewal" : "New key"}</span><Status state={r.state} /></Link>)}{data.approvedBy.map((a: any, i: number) => <p key={i} className="mt-2 text-xs text-mute">{a.name} approved{a.narrowed ? " narrower access" : ""}: “{a.reason}”</p>)}</Card>}
    </div><aside><History events={data.history} /></aside></div>
    {action && <ActionDialog key={action} action={action} data={data} onClose={() => setAction("")} />}
  </div>;
}
