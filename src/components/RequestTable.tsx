"use client";
import Link from "next/link";
import { Empty, fmtAt, Risk, Status } from "./ui";

export function RequestTable({ rows, empty }: { rows: any[]; empty: string }) {
  if (!rows.length) return <Empty>{empty}</Empty>;
  return <div className="overflow-x-auto"><table><thead><tr><th>Request</th><th>Tool</th><th>Purpose</th><th>Risk</th><th>Status</th><th>Waiting for</th><th>Due</th></tr></thead>
    <tbody>{rows.map((r) => (
      <tr key={r.id} className="hover:bg-soft">
        <td><Link href={`/requests/${r.id}`} className="font-medium text-brand hover:underline">{r.id}</Link><div className="text-xs text-mute">{r.requester}{r.type === "RENEWAL" ? " · renewal" : ""}</div></td>
        <td className="whitespace-nowrap">{r.tool || "—"}</td><td className="min-w-56">{r.state === "DRAFT" && r.sourceText ? r.sourceText : r.purpose}</td>
        <td><Risk level={r.riskLevel} emergency={r.emergency} /></td><td><Status state={r.state} /></td>
        <td>{r.waitingFor.join(", ") || "—"}{r.escalated && <div className="text-xs text-red-600">Escalated</div>}</td><td className="whitespace-nowrap">{fmtAt(r.dueAt)}</td>
      </tr>))}</tbody></table></div>;
}
