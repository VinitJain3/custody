"use client";
import Link from "next/link";
import { useApi } from "@/lib/api";
import { useMe } from "@/components/me";
import { Card, Empty, fmtDate, Head, Loading, Status } from "@/components/ui";

export default function Loans() {
  const me = useMe();
  const { data, error } = useApi("loans");
  if (!data) return <Loading error={error} />;
  return <><Head title={me.user.role === "REQUESTER" ? "My loans" : "Loans"} sub="A review date is when someone confirms the key is still needed. Expiry is when the key stops working." />
    <Card>{data.length ? <div className="overflow-x-auto"><table><thead><tr><th>Loan</th><th>Borrower</th><th>Access limit</th><th>Review date</th><th>Credential expiry</th><th>Status</th><th>Service</th></tr></thead><tbody>{data.map((l: any) => <tr key={l.id} className="hover:bg-soft"><td><Link href={`/credentials/${l.keyId}`} className="font-medium text-brand">{l.id}</Link><div className="text-xs text-mute">{l.keyId} · {l.application}</div></td><td>{l.borrower}</td><td className="min-w-48">{l.access}</td><td>{fmtDate(l.reviewDate)}</td><td>{l.expiresAt ? fmtDate(l.expiresAt) : "Not set"}</td><td><Status state={l.status} /></td><td><span className={`inline-block size-2 rounded-full ${l.running ? "bg-emerald-500" : "bg-slate-300"}`} /> {l.running ? "Running" : "Stopped"}</td></tr>)}</tbody></table></div> : <Empty>No loans yet. They appear here once a request is approved, or when someone takes on an existing key.</Empty>}</Card></>;
}
