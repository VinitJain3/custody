"use client";
import Link from "next/link";
import { useState } from "react";
import { api, ApiError, refreshAll } from "@/lib/api";
import { durationLabel, PERMISSIONS, REACH, SENSITIVITY, SLOT_LABEL, STATE_LABEL } from "@/lib/constants";
import { Banner, Card, Facts, Field, fmtAt, fmtDate, Head, History, Risk, Spinner, Status, Tag } from "./ui";

const Access = ({ a }: { a: any }) => <ul className="mt-2 space-y-1 text-sm"><li><b>{PERMISSIONS[a.permission as "READ"] ?? "—"}</b></li><li>{a.resourceDetail || a.access}</li><li>{REACH[a.reach as "ONE"]}</li>{a.durationDays && <li>For {durationLabel(a.durationDays)}</li>}</ul>;
const CHOICES: Record<string, string> = { NARROW: "Approve narrower access", APPROVE: "Approve requested access", CHANGES: "Request changes", REJECT: "Decline" };

function Decide({ data, reload }: { data: any; reload: () => void }) {
  const [decision, setDecision] = useState(data.can.narrow && data.evaluation?.overScoped ? "NARROW" : "APPROVE"),
    [reason, setReason] = useState(data.can.narrow && data.evaluation?.overScoped && data.resource ? `${data.resource.access} is enough for this.` : ""), [conditions, setConditions] = useState(""), [confirmed, setConfirmed] = useState(false), [error, setError] = useState(""), [busy, setBusy] = useState(false);
  const approving = decision === "APPROVE" || decision === "NARROW";
  const confirmText = data.resource?.confirmText;
  async function send() {
    setBusy(true); setError("");
    try { await api(`requests/${data.request.id}/decision`, "POST", { decision, reason, conditions, confirmed }); reload(); refreshAll(); }
    catch (e) { setError((e as ApiError).message); }
    setBusy(false);
  }
  return <Card title="Your decision" className="border-brand">
    <div role="radiogroup" className="grid gap-2 sm:grid-cols-2">{Object.entries(CHOICES).filter(([k]) => k !== "NARROW" || data.can.narrow).map(([k, l]) => <label key={k} className={`flex cursor-pointer gap-3 rounded-lg border p-3 text-sm font-medium ${decision === k ? "border-brand bg-indigo-50" : "border-line"}`}><input type="radio" name="decision" checked={decision === k} onChange={() => { if (k !== "NARROW" && decision === "NARROW") setReason(""); setDecision(k); setError(""); }} />{l}</label>)}</div>
    {decision && <div className="fade mt-4 space-y-3">
      <Field label={decision === "APPROVE" ? "Reason (optional, the requester sees it)" : "Reason (the requester sees this)"}><textarea className="input min-h-20" value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
      {approving && <Field label="Conditions (optional)"><input className="input" value={conditions} onChange={(e) => setConditions(e.target.value)} /></Field>}
      {approving && confirmText && <label className="flex gap-2 text-sm"><input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />{confirmText}</label>}
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      <button className={`btn ${decision === "REJECT" ? "btn-danger" : "btn-primary"}`} disabled={busy} onClick={send}>{busy && <Spinner />}{CHOICES[decision]}</button>
    </div>}
  </Card>;
}

export function RequestView({ data, reload, onEdit }: { data: any; reload: () => void; onEdit: () => void }) {
  const r = data.request, n = data.names, ev = data.evaluation, asked = r.asked ?? data.effective, granted = r.granted;
  const [error, setError] = useState("");
  const act = async (p: string) => { setError(""); try { await api(`requests/${r.id}/${p}`, "POST"); reload(); refreshAll(); } catch (e) { setError((e as Error).message); } };
  const answer = async (yes: boolean) => { try { await api(`requests/${r.id}/share`, "POST", { yes }); reload(); refreshAll(); } catch (e) { setError((e as Error).message); } };
  const current = data.approvals.filter((a: any) => a.current), pending = current.filter((a: any) => a.status === "PENDING");
  const cut = granted && asked && (granted.permission !== asked.permission || granted.reach !== asked.reach) && current.some((a: any) => a.narrowed);
  const auto = !data.approvals.length && ["APPROVED", "ISSUING", "ISSUE_FAILED", "FULFILLED"].includes(r.state);
  const flow = ["DRAFT", "SUBMITTED", "VALIDATING", "AWAITING_APPROVAL", "APPROVED", "ISSUING", "FULFILLED"].filter((s) => !auto || s !== "AWAITING_APPROVAL");
  const at = flow.indexOf(({ CHANGES_REQUESTED: "AWAITING_APPROVAL", REJECTED: "AWAITING_APPROVAL", ISSUE_FAILED: "ISSUING", BLOCKED: "VALIDATING" } as any)[r.state] ?? r.state);
  const reasons = current.filter((a: any) => a.reason);
  const recommended = ev?.recommended;
  return <div>
    <Link href="/requests" className="text-sm text-brand">← Requests</Link>
    <div className="mt-2 mb-2 flex flex-wrap items-center gap-2 text-sm text-mute">{r.id}<Status state={r.state} /><Risk level={r.riskLevel ?? ev?.level} emergency={r.emergency} />{r.type === "RENEWAL" && <Tag tone="blue">Renewal</Tag>}</div>
    <Head title={r.application || "Request"} sub={data.purpose}>{data.can.edit && <button className="btn btn-primary" onClick={onEdit}>Edit and resend</button>}{data.can.withdraw && <button className="btn btn-danger" onClick={() => act("withdraw")}>Withdraw</button>}</Head>
    {at >= 0 && !auto && <ol className="mb-6 flex gap-2 overflow-x-auto">{flow.map((s, i) => <li key={s} className={`min-w-24 flex-1 border-t-4 pt-1 text-xs ${i < at || r.state === "FULFILLED" ? "border-emerald-500 text-mute" : i === at ? ["REJECTED", "BLOCKED", "ISSUE_FAILED"].includes(r.state) ? "border-red-500 font-semibold text-red-600" : "border-brand font-semibold" : "border-line text-mute"}`}>{i === at ? STATE_LABEL[r.state] : STATE_LABEL[s]}</li>)}</ol>}
    <div className="grid gap-6 lg:grid-cols-[1fr_320px]"><div className="min-w-0 space-y-4">
      {["SUBMITTED", "VALIDATING", "APPROVED", "ISSUING"].includes(r.state) && <Banner title={<span className="flex items-center gap-2"><Spinner />{r.state === "ISSUING" ? "Creating the key (simulated)…" : "Working on it…"}</span>} />}
      {r.state === "AWAITING_APPROVAL" && !data.can.decide && <Banner tone="amber" title={`Waiting for ${pending.map((a: any) => a.approver).join(" and ")}`}>Due by {fmtAt(pending[0]?.dueAt)}. If nobody answers it escalates. It is never approved by default.</Banner>}
      {r.state === "CHANGES_REQUESTED" && <Banner tone="amber" title="Changes requested">{reasons.map((a: any) => <p key={a.id}>{a.approver}: “{a.reason}”</p>)}</Banner>}
      {r.state === "REJECTED" && <Banner tone="red" title="Declined">{reasons.filter((a: any) => a.status === "REJECTED").map((a: any) => <p key={a.id}>{a.approver}: “{a.reason}”</p>)}</Banner>}
      {r.state === "BLOCKED" && <Banner tone="red" title="Blocked">{r.blockedReason}</Banner>}
      {r.state === "ISSUE_FAILED" && <Banner tone="red" title="Approved, but the key wasn't created"><p>{data.job?.error} Your approval is safe.</p>{data.can.retry && <button className="btn btn-primary mt-2" onClick={() => act("retry")}>Try again</button>}</Banner>}
      {r.state === "FULFILLED" && data.loan && <Banner tone="green" title={r.type === "RENEWAL" ? "The loan is renewed" : "The key is ready"}><p>{r.application} reads it from the secure store. Nobody sees or copies it. Reference {data.loan.keyId}.</p><Link className="btn btn-primary mt-2" href={`/credentials/${data.loan.keyId}`}>Open the loan</Link></Banner>}
      {data.share && <Banner tone={data.share.status === "DECLINED" ? "red" : data.share.status === "PENDING" ? "amber" : "green"} title={data.share.status === "PENDING" ? (data.share.mine ? `${n.requester} would like to use your ${data.share.output}` : `Waiting for ${data.share.owner} to share the ${data.share.output}`) : data.share.status === "ACCEPTED" ? `${data.share.owner} shared the ${data.share.output}` : `${data.share.owner} can’t share the ${data.share.output}`}>
        <p>No new key is made, and {data.share.keyId} itself is never shared.{data.share.status === "DECLINED" && " Send a new request and say why you need your own."}</p>
        {data.share.mine && data.share.status === "PENDING" && <div className="mt-2 flex gap-2"><button className="btn btn-primary" onClick={() => answer(true)}>Share it</button><button className="btn" onClick={() => answer(false)}>I can’t share it</button></div>}
      </Banner>}
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      {data.can.decide && <><Banner title={`${n.requester} asks you: ${data.purpose}`}>{ev?.reasons.length ? `Needs a person because of: ${ev.reasons.join("; ")}.` : ""}</Banner><Decide data={data} reload={reload} /></>}
      {r.type === "RENEWAL" && <Card title="Why it is still needed"><p className="text-sm">{r.reason}</p></Card>}
      {cut && <Card title="Approved with less access"><div className="grid gap-3 sm:grid-cols-2"><div className="rounded-lg border border-line p-3"><Tag>Asked for</Tag><Access a={asked} /></div><div className="rounded-lg border-2 border-brand p-3"><Tag tone="green">Granted</Tag><Access a={granted} /></div></div></Card>}
      {!cut && <Card title={recommended && ev.overScoped ? "Requested access is more than the job needs" : "Access"}><div className="grid gap-3 sm:grid-cols-2"><div className="rounded-lg border border-line p-3"><Tag>Requested</Tag><Access a={asked} /></div>{recommended ? <div className={`rounded-lg p-3 ${ev.overScoped ? "border-2 border-brand" : "border border-line"}`}><Tag tone="green">{ev.overScoped ? "Recommended" : "Narrowest option"}</Tag><Access a={{ ...recommended, durationDays: recommended.maxDays ? Math.min(recommended.maxDays, asked.durationDays ?? r.durationDays) : null }} />{recommended.template && <p className="mt-1 text-xs text-mute">{recommended.template}</p>}</div> : <div className="rounded-lg border border-dashed border-line p-3 text-sm text-mute">No recommendation, because the resource is unknown.</div>}</div></Card>}
      <details><summary className="cursor-pointer text-sm font-medium text-brand">Risk checks and full record</summary><div className="mt-3 space-y-4">
      {ev && <Card title="Risk assessment"><table><thead><tr><th>Check</th><th>This request</th><th>Result</th></tr></thead><tbody>{ev.factors.map((f: any) => <tr key={f.dimension}><td>{f.dimension}</td><td>{f.why}</td><td><Tag tone={f.higher ? "amber" : "green"}>{f.higher ? "Raises risk" : "Fine"}</Tag></td></tr>)}</tbody></table><p className="mt-3 text-xs text-mute">Fixed rules decide this{ev.rules.length ? ` (${ev.rules.join(", ")})` : ""}. No AI is involved. {ev.route}</p></Card>}
      <Card title="The request"><Facts rows={[["Requester", `${n.requester}, ${n.team}`], ["Borrower", n.borrower], ["Accountable lead", r.leadId ? n.lead : "No manager on record, so Security covers"], ["Backup team", n.backupTeam], ["Tool", `${n.tool} · ${r.environment}`], ["Resource", data.resource?.name], ["Data", SENSITIVITY[r.sensitivity as "INTERNAL"]], ...(r.emergency ? [["Incident", `${r.incidentId}: ${r.reason}`] as [string, string]] : []), ["If turned off", r.turnOffImpact || "Not recorded yet"], ["Could go wrong", r.consequence], ["Needed by", r.neededBy ? (r.neededBy.includes("T00:00") ? fmtDate(r.neededBy) : fmtAt(r.neededBy)) : "Not given"], ...(r.diffReason ? [["Why not reuse?", r.diffReason] as [string, string]] : [])]} /></Card>
      </div></details>
      {!!data.related.length && <Card title="Related credentials"><table><tbody>{data.related.map((c: any) => <tr key={c.keyId}><td><Link href={`/credentials/${c.keyId}`} className="font-medium text-brand">{c.keyId}</Link></td><td>{c.connects}<div className="text-xs text-mute">{c.capability}{c.notice ? ` · ${c.notice}` : ""}</div></td><td>{c.owner ?? <Tag tone="red">No known owner</Tag>}</td></tr>)}</tbody></table><p className="hint">A credential with no owner is a separate remediation issue. It is not a substitute for this request.</p></Card>}
    </div>
    <aside className="space-y-4">
      {!!current.length && <Card title="Required approvals"><ul className="space-y-3">{current.map((a: any) => <li key={a.id} className="text-sm"><span className="flex justify-between gap-2"><b>{a.approver}</b><Status state={a.status} /></span><span className="text-xs text-mute">{SLOT_LABEL[a.slot]}{a.status === "PENDING" ? ` · due ${fmtAt(a.dueAt)}` : ""}{a.escalated ? " · escalated" : ""}</span>{a.reason && <p className="text-xs">“{a.reason}”</p>}{a.conditions && <p className="text-xs">Condition: {a.conditions}</p>}</li>)}</ul></Card>}
      <History events={data.history} />
    </aside></div>
  </div>;
}
