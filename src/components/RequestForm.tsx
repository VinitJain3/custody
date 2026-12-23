"use client";
import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { api, ApiError, useApi } from "@/lib/api";
import { DURATIONS, durationLabel, ENVIRONMENTS, FREQUENCIES, PERMISSIONS, REACH, SENSITIVITY } from "@/lib/constants";
import { Banner, Card, Field, fmtDate, Head, Loading, Risk, Spinner, Tag } from "./ui";
import { purposeSentence } from "@/server/policy";

const KEYS = ["toolId", "environment", "application", "resourceKey", "borrowerId", "teamId", "leadId", "backupTeamId", "transferRoute", "action", "process", "permission", "reach", "resourceDetail", "consequence", "frequency", "durationDays", "reviewDate", "offSwitch", "turnOffImpact", "recallPlan", "rollbackPlan", "incidentId", "reason", "diffReason"];
/** Fields filled in automatically. They sit under "Change details". */
const DETAILS = ["borrowerId", "teamId", "leadId", "backupTeamId", "transferRoute", "environment", "resourceDetail", "consequence", "frequency", "durationDays", "reviewDate", "offSwitch", "recallPlan", "rollbackPlan", "permission", "reach"];
const Question = ({ n, title, children }: { n: number; title: string; children: ReactNode }) => (
  <fieldset className="flex gap-3"><span aria-hidden className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-full bg-indigo-50 text-xs font-semibold text-brand">{n}</span><div className="min-w-0 flex-1"><legend className="mb-2 font-medium">{title}</legend>{children}</div></fieldset>
);

export function RequestForm({ data, setData, reload, onView }: { data: any; setData: (d: any) => void; reload: () => void; onView: () => void }) {
  const { data: meta, error: metaError } = useApi("meta", 60_000);
  const r = data.request, eff = data.effective, id = r.id, emergency = r.emergency;
  const [form, setForm] = useState<any>(() => Object.fromEntries(KEYS.map((k) => [k, k === "reviewDate" ? r[k]?.slice(0, 10) ?? "" : r[k]])));
  const [errors, setErrors] = useState<Record<string, string>>({}), [top, setTop] = useState(""), [access2, setAccess2] = useState(false), [busy, setBusy] = useState(false), [saved, setSaved] = useState("Saved");
  const [matches, setMatches] = useState<any[]>(r.matchChecked ? data.matches : []), [open, setOpen] = useState(false);
  const pending = useRef<Record<string, unknown>>({}), timer = useRef<ReturnType<typeof setTimeout>>(undefined), chain = useRef<Promise<unknown>>(Promise.resolve());

  // Drafts are saved on the server as you type.
  const flush = () => {
    clearTimeout(timer.current);
    const body = pending.current; pending.current = {};
    if (Object.keys(body).length) chain.current = chain.current.then(async () => {
      try { setData(await api(`requests/${id}`, "PATCH", body)); setSaved("Saved"); }
      catch (e) { setSaved("Not saved"); setTop((e as Error).message); }
    });
    return chain.current;
  };
  useEffect(() => () => { flush(); }, []); // eslint-disable-line
  const set = (patch: Record<string, unknown>, now = false) => {
    setForm((f: any) => ({ ...f, ...patch }));
    setErrors((e) => Object.fromEntries(Object.entries(e).filter(([k]) => !(k in patch))));
    Object.assign(pending.current, patch); setSaved("Saving…");
    clearTimeout(timer.current); timer.current = setTimeout(flush, now ? 0 : 500);
  };

  // Look for something that already does the job as soon as the tool, resource and access are known.
  useEffect(() => {
    if (emergency) return;
    if (!form.resourceKey) { setMatches([]); return; }
    let stale = false;
    flush().then(() => api(`requests/${id}/connections`, "POST")).then((x) => { if (!stale) setMatches(x.matches); }).catch(() => {});
    return () => { stale = true; };
  }, [form.resourceKey, form.permission]); // eslint-disable-line

  if (!meta) return <Loading error={metaError} />;
  const tool = meta.tools.find((t: any) => t.id === form.toolId), resource = tool?.resources.find((x: any) => x.key === form.resourceKey);
  const ev = data.evaluation, people = meta.people;
  const value = (k: string) => form[k] || (eff as any)[k] || "";
  const reviewShown = form.reviewDate || eff.reviewDate?.slice(0, 10) || "";

  const low = !ev || ev.level === "LOW";
  // One box for the purpose. Seeded requests arrive in three parts and are shown as one sentence.
  const purpose = form.action || form.process ? purposeSentence(form.application, form.action, form.process) : form.application ?? "";
  const purposeError = errors.application ?? errors.action ?? errors.process;
  const purposeBox = <Field label="One sentence: what will use the key, and why?" error={purposeError}><textarea className="input min-h-16" aria-invalid={!!purposeError} placeholder="Retention report for the weekly product review" value={purpose} onChange={(e) => set({ application: e.target.value, action: "", process: "" })} /></Field>;
  async function send() {
    setBusy(true); setTop("");
    try {
      await flush();
      if (!emergency) setMatches((await api(`requests/${id}/connections`, "POST")).matches);
      await api(`requests/${id}/submit`, "POST"); onView(); reload();
    } catch (x) {
      const e = x as ApiError; setTop(e.message); setErrors(e.fields ?? {});
      if (Object.keys(e.fields ?? {}).some((k) => DETAILS.includes(k))) setOpen(true);
    }
    setBusy(false);
  }
  async function reuse(credentialId: string) { setBusy(true); try { await flush(); await api(`requests/${id}/reuse`, "POST", { credentialId }); onView(); reload(); } catch (e) { setTop((e as Error).message); } setBusy(false); }

  const input = (k: string, label: string, props: any = {}, hint?: string) => <Field label={label} error={errors[k]} hint={hint}><input className="input" aria-invalid={!!errors[k]} value={form[k] ?? ""} onChange={(e) => set({ [k]: e.target.value })} {...props} /></Field>;
  const area = (k: string, label: string, placeholder = "") => <Field label={label} error={errors[k]}><textarea className="input min-h-16" aria-invalid={!!errors[k]} placeholder={placeholder} value={form[k] ?? ""} onChange={(e) => set({ [k]: e.target.value })} /></Field>;
  const select = (k: string, label: string, options: [any, string, boolean?][], current: unknown, change: (v: string) => Record<string, unknown>, empty?: string) => <Field label={label} error={errors[k]}><select className="input" aria-invalid={!!errors[k]} value={String(current ?? "")} onChange={(e) => set(change(e.target.value), true)}>{empty && <option value="">{empty}</option>}{options.map(([v, l, off]) => <option key={v} value={v} disabled={off}>{l}</option>)}</select></Field>;
  // Changing what is being asked for resets the values that were worked out from it.
  const fresh = { permission: "", reach: "", resourceDetail: "", consequence: "", durationDays: 0, reviewDate: null };
  const access = () => ({ resourceDetail: "", durationDays: 0, reviewDate: null });

  const toolSelect = select("toolId", "Tool", meta.tools.map((t: any) => [t.id, t.name]), form.toolId, (v) => ({ toolId: v || null, resourceKey: null, ...(emergency ? {} : fresh) }), "Choose a tool");
  const resourceSelect = select("resourceKey", "Resource", (tool?.resources ?? []).map((x: any) => [x.key, x.name]), form.resourceKey, (v) => ({ resourceKey: v || null, ...(emergency ? { resourceDetail: "", consequence: "" } : fresh) }), tool ? "Choose one" : "Choose a tool first");
  const borrower = select("borrowerId", "Borrower", people.map((p: any) => [p.id, p.employed ? p.name : `${p.name}: has left Kestrel`, !p.employed]), form.borrowerId, (v) => ({ borrowerId: v }));

  const banner = <>
    {r.state === "CHANGES_REQUESTED" && <Banner tone="amber" title="Changes were requested">{data.approvals.filter((a: any) => a.status === "CHANGES").slice(-1).map((a: any) => <p key={a.id}>{a.approver}: “{a.reason}”</p>)}</Banner>}
    {r.state === "BLOCKED" && <Banner tone="red" title="This request is blocked">{r.blockedReason}</Banner>}
  </>;
  const head = <><Link href="/requests" className="text-sm text-brand">← Requests</Link><div className="mt-2"><Head title={emergency ? "Get an emergency key" : "Request a key"} sub={<>{id}{r.sourceText && ` · “${r.sourceText}”`} · {saved}</>} /></div></>;
  const failure = (top || Object.keys(errors).length > 0) && <p role="alert" className="text-sm text-red-600">{top || "Fix the marked answers. No complete record, no key."}</p>;

  if (emergency) return <div>{head}<div className="grid gap-6 lg:grid-cols-[1fr_300px]"><div className="space-y-4">{banner}
    <Card title="Only what's needed to page someone now"><div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">{input("incidentId", "Incident ID", { placeholder: "From your incident tool" })}{borrower}</div>
      {area("reason", "What is broken?")}
      <div className="grid gap-4 sm:grid-cols-2">{toolSelect}{resourceSelect}</div>
      {purposeBox}
      {input("resourceDetail", "What may it touch?", { placeholder: eff.resourceDetail || "Set once you choose the resource" }, "Leave empty for the narrowest access that does the job.")}
      <p className="text-sm text-mute">The key ends 24 hours after it is issued.</p>
    </div></Card>
    {failure}
    <button className="btn btn-primary" disabled={busy} onClick={send}>{busy && <Spinner />}Page the on-call admin</button>
  </div><Banner tone="red" title="What happens when you send"><p>Security is told straight away.</p><p className="mt-1">{data.names.techAdmin || "The tool admin"} is paged. After 10 minutes with no answer, {data.names.backupAdmin || "the backup"} is paged.</p><p className="mt-1">You finish the full record within 24 hours, and it is reviewed the next day.</p></Banner></div></div>;

  const who = people.find((p: any) => p.id === form.borrowerId)?.name;
  return <div>{head}
    <div className="grid gap-6 lg:grid-cols-[1fr_300px]"><div className="space-y-4">{banner}
      <Card><div className="space-y-6">
        <Question n={1} title="What do you need?">
          <div className="grid gap-3 xl:grid-cols-2">{toolSelect}{resourceSelect}</div>
          {resource && <div className="mt-3 text-sm">
            <p>It can <b>{PERMISSIONS[value("permission") as "READ"]?.toLowerCase()}</b>, covering <b>{REACH[value("reach") as "ONE"]?.toLowerCase()}</b>. <button className="text-brand underline" aria-expanded={access2} onClick={() => setAccess2(!access2)}>Change</button></p>
            {(access2 || errors.permission || errors.reach) && <div className="fade mt-2 grid gap-3 xl:grid-cols-2">
              {select("permission", "It can", Object.entries(PERMISSIONS).filter(([k]) => k !== "POST" || tool?.name === "Slack"), value("permission"), (v) => ({ permission: v, ...access() }))}
              {select("reach", "Covering", Object.entries(REACH), value("reach"), (v) => ({ reach: v, ...access() }))}
            </div>}
          </div>}
        </Question>
        <Question n={2} title="What’s it for?">{purposeBox}</Question>
        {!low && <Question n={3} title="What stops if it’s turned off?">{input("turnOffImpact", "Asked because this isn’t low risk", { placeholder: "The weekly report has to be done by hand" })}</Question>}
      </div></Card>

      {matches.map((m) => <Banner key={m.keyId} tone="blue" title={`This already exists: ${m.output}`}>
        <p>{m.keyId} ({m.connects}) can “{m.capability.toLowerCase()}”. {m.owner} looks after it. Use the {m.output} and you won't need a key. The key itself is never shown or shared.</p>
        <button className="btn btn-primary mt-3 mb-3" disabled={busy} onClick={() => reuse(m.id)}>Use the {m.output} instead</button>
        {area("diffReason", "Need something different? Say what it can't give you", "For example: totals split by campaign")}</Banner>)}
      {ev?.overScoped && <Banner tone="amber" title="This is more than the job needs"><p><Tag tone="green">Recommended</Tag> {ev.recommended.access}{ev.recommended.maxDays && ` · up to ${durationLabel(ev.recommended.maxDays)}`}</p>
        <button className="btn btn-primary mt-3" onClick={() => set({ permission: ev.recommended.permission, reach: ev.recommended.reach, ...access() }, true)}>Use the recommended access</button></Banner>}

      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm"><span className="font-medium">Filled in for you:</span> <span className="text-mute">{who} is the borrower{resource && <> · {eff.sensitivity && SENSITIVITY[eff.sensitivity as "INTERNAL"].toLowerCase()} data · ends after {durationLabel(eff.durationDays)} · review by {fmtDate(eff.reviewDate)} · {eff.offSwitch.toLowerCase()} can turn it off</>}</span></p>
          <button className="btn" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? "Hide details" : "Change details"}</button>
        </div>
        {open && <div className="fade mt-4 space-y-4 border-t border-line pt-4">
          <div className="grid gap-4 sm:grid-cols-2">{borrower}
            {select("teamId", "Team", meta.teams.map((t: any) => [t.id, t.name]), form.teamId, (v) => ({ teamId: v || null }), "Choose one")}
            {select("leadId", "Manager or accountable lead", people.filter((p: any) => p.employed && p.id !== form.borrowerId).map((p: any) => [p.id, p.name]), form.leadId, (v) => ({ leadId: v || null }), "Choose one")}
            {select("backupTeamId", "Backup team", meta.teams.map((t: any) => [t.id, t.name]), form.backupTeamId, (v) => ({ backupTeamId: v || null }), "Choose one")}
          </div>
          {input("transferRoute", "If the borrower leaves")}
          {low && input("turnOffImpact", "What stops if it’s turned off?", { placeholder: eff.turnOffImpact || "Filled from your sentence" })}
          {input("resourceDetail", "Specific resources", { placeholder: eff.resourceDetail }, "Name the tables, projects or channels.")}
          {input("consequence", "What could go wrong if it is misused?", { placeholder: eff.consequence })}
          <div className="grid gap-4 sm:grid-cols-2">
            {select("environment", "Environment", ENVIRONMENTS.map((e) => [e, e === "Unknown" ? "Not sure" : e]), form.environment, (v) => ({ environment: v, ...access() }))}
            {select("frequency", "How often it runs (optional)", FREQUENCIES.map((f) => [f, f]), form.frequency, (v) => ({ frequency: v }), "Not stated")}
            {select("durationDays", "Credential expires after", DURATIONS.map(([v, l]) => [v, l]), form.durationDays || eff.durationDays, (v) => ({ durationDays: Number(v), reviewDate: null }))}
            {input("reviewDate", "Loan review date", { type: "date", value: reviewShown })}
            {select("offSwitch", "Who can turn it off?", [["Tool admin", `Tool admin${data.names.techAdmin ? ` (${data.names.techAdmin})` : ""}`], ["Backup admin", "Backup admin"], ["Security", "Security"]], value("offSwitch"), (v) => ({ offSwitch: v }))}
          </div>
          {area("recallPlan", "How it gets turned off", eff.recallPlan)}{area("rollbackPlan", "How service is restored", eff.rollbackPlan)}
        </div>}
      </Card>
      {failure}
      <button className="btn btn-primary" disabled={busy} onClick={send}>{busy && <Spinner />}{ev?.auto ? "Get key" : "Send request"}</button>
    </div>
    <aside><Card title="What happens next" className="lg:sticky lg:top-6">{ev ? <div className="space-y-2 text-sm"><Risk level={ev.level} /><p>{ev.route}</p><p className="text-mute">{ev.auto ? "Usually under 2 minutes." : "Expect an answer the same day."}</p>{!!ev.reasons.length && <ul className="list-disc pl-4 text-mute">{ev.reasons.map((x: string) => <li key={x}>{x}</li>)}</ul>}</div> : <p className="text-sm text-mute">Choose a tool and resource to see who decides and how long it should take.</p>}</Card></aside></div></div>;
}
