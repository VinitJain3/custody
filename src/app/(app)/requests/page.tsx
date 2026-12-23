"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { useApi } from "@/lib/api";
import { Card, Head, Loading } from "@/components/ui";
import { RequestTable } from "@/components/RequestTable";
import { NewRequest } from "@/components/NewRequest";
import { useMe } from "@/components/me";

function List() {
  const me = useMe();
  const q = useSearchParams().get("filter");
  const approver = me.user.role !== "REQUESTER";
  const filter = q ?? (approver ? "inbox" : "mine");
  const { data, error } = useApi(`requests?filter=${filter}`);
  const tabs = approver ? [["inbox", "Awaiting me"], ["awaiting", "All waiting"], ["emergency", "Emergencies"], ["decided", "Decided"], ["mine", "My own"], ["all", "Everything"]] : [["mine", "All mine"], ["pending", "Pending"], ["attention", "Needs me"], ["all", "Everything I can see"]];
  return <>
    <Head title={approver ? "Requests and approvals" : "My requests"} sub={approver ? "No answer never means yes." : undefined}><NewRequest /></Head>
    <div className="mb-3 flex flex-wrap gap-2">{tabs.map(([k, l]) => <Link key={k} href={`/requests?filter=${k}`} className={`btn ${filter === k ? "btn-primary" : ""}`}>{l}</Link>)}</div>
    {data ? <Card><RequestTable rows={data} empty={filter === "inbox" ? "Nothing is waiting for your decision." : "No requests in this view."} /></Card> : <Loading error={error} />}
  </>;
}
export default function Requests() { return <Suspense><List /></Suspense>; }
