"use client";
import Link from "next/link";
import { useEffect, useRef, type ReactNode } from "react";
import { STATE_LABEL } from "@/lib/constants";

export const fmtDate = (d?: string | null) => (d ? new Date(d).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : "Unknown");
export const fmtAt = (d?: string | null) => (d ? `${new Date(d).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" })}, ${new Date(d).toISOString().slice(11, 16)}` : "—");

const TONES: Record<string, string> = {
  green: "bg-emerald-50 text-emerald-800 ring-emerald-200", amber: "bg-amber-50 text-amber-800 ring-amber-200", red: "bg-red-50 text-red-700 ring-red-200",
  blue: "bg-indigo-50 text-indigo-700 ring-indigo-200", grey: "bg-slate-100 text-slate-600 ring-slate-200",
};
export const Tag = ({ tone = "grey", children }: { tone?: string; children: ReactNode }) => <span className={`inline-block whitespace-nowrap rounded-md px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${TONES[tone]}`}>{children}</span>;
const STATE_TONE: Record<string, string> = { AWAITING_APPROVAL: "amber", CHANGES_REQUESTED: "amber", BLOCKED: "red", REJECTED: "red", ISSUE_FAILED: "red", FULFILLED: "green", APPROVED: "green", ACTIVE: "green", RESOLVED_WITHOUT_KEY: "green", ISSUING: "blue", SUBMITTED: "blue", VALIDATING: "blue", IN_REVIEW: "amber", SUSPENDED: "amber", EXPIRED: "grey", REVOKED: "red", PENDING: "amber", SUCCEEDED: "green", FAILED: "red" };
export const Status = ({ state }: { state: string }) => <Tag tone={STATE_TONE[state]}>{STATE_LABEL[state] ?? state}</Tag>;
export const Risk = ({ level, emergency }: { level?: string | null; emergency?: boolean }) => emergency ? <Tag tone="red">Emergency</Tag> : level ? <Tag tone={level === "LOW" ? "green" : level === "MEDIUM" ? "blue" : "amber"}>{level[0] + level.slice(1).toLowerCase()} risk</Tag> : null;

export function Head({ title, sub, children }: { title: ReactNode; sub?: ReactNode; children?: ReactNode }) {
  return <div className="mb-6 flex flex-wrap items-start justify-between gap-3"><div><h1>{title}</h1>{sub && <p className="mt-1 text-sm text-mute">{sub}</p>}</div>{children && <div className="flex flex-wrap gap-2">{children}</div>}</div>;
}
export const Card = ({ title, children, className = "" }: { title?: ReactNode; children: ReactNode; className?: string }) => <section className={`card ${className}`}>{title && <h2 className="mb-3">{title}</h2>}{children}</section>;
export const Empty = ({ children }: { children: ReactNode }) => <p className="rounded-lg border border-dashed border-line px-4 py-6 text-center text-sm text-mute">{children}</p>;
export const Loading = ({ error }: { error?: string | null }) => error ? <div role="alert" className="card border-red-200 text-sm text-red-700">{error} <Link href="/overview" className="underline">Back to overview</Link></div> : <div role="status" className="space-y-3"><span className="sr-only">Loading</span>{[1, 2, 3].map((i) => <div key={i} className="h-20 animate-pulse rounded-xl bg-slate-200/60" />)}</div>;
export const Spinner = () => <span aria-hidden className="size-4 animate-spin rounded-full border-2 border-current border-t-transparent" />;
export const Banner = ({ tone = "blue", title, children }: { tone?: string; title: ReactNode; children?: ReactNode }) => <div className={`fade rounded-xl p-4 ring-1 ring-inset ${TONES[tone]}`}><p className="font-semibold">{title}</p>{children && <div className="mt-1 text-sm text-ink">{children}</div>}</div>;
export function Facts({ rows }: { rows: [ReactNode, ReactNode][] }) {
  return <dl className="grid gap-x-4 gap-y-2 text-sm sm:grid-cols-[150px_1fr]">{rows.map(([k, v], i) => <div key={i} className="contents"><dt className="text-mute">{k}</dt><dd className="mb-2 break-words sm:mb-0">{v || <span className="text-mute">Unknown</span>}</dd></div>)}</dl>;
}
export function History({ events }: { events: any[] }) {
  return <Card title="History">{events.length === 0 ? <Empty>Nothing yet.</Empty> : <ol className="space-y-3 border-l border-line pl-4">{events.map((e) => (
    <li key={e.id} className="relative text-sm"><span className="absolute top-1.5 -left-[21px] size-2 rounded-full bg-brand" />{e.action}{e.simulated && <span className="ml-1 text-xs text-mute">(simulated)</span>}
      <div className="text-xs text-mute">{fmtAt(e.at)} · {e.actorName}</div>{e.reason && <div className="text-xs text-mute">{e.reason}</div>}</li>))}</ol>}</Card>;
}
export function Modal({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { const d = ref.current!; if (open && !d.open) d.showModal(); if (!open && d.open) d.close(); }, [open]);
  return <dialog ref={ref} onClose={onClose} aria-label={title} className="m-auto w-[min(560px,calc(100vw-24px))] rounded-2xl border border-line p-6 text-ink shadow-xl backdrop:bg-slate-900/40">{open && <><h2 className="mb-4 text-lg">{title}</h2>{children}</>}</dialog>;
}
export function Field({ label, error, hint, children }: { label: string; error?: string; hint?: ReactNode; children: ReactNode }) {
  return <label className="block"><span className="label">{label}</span>{children}{hint && !error && <p className="hint">{hint}</p>}{error && <p role="alert" className="mt-1 text-xs text-red-600">{error}</p>}</label>;
}
