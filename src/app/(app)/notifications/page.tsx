"use client";
import Link from "next/link";
import { api, refreshAll, useApi } from "@/lib/api";
import { Card, Empty, fmtAt, Head, Loading, Tag } from "@/components/ui";

export default function Notifications() {
  const { data, error } = useApi("notifications");
  if (!data) return <Loading error={error} />;
  const read = async (id?: string) => { await api("notifications/read", "POST", { id }); refreshAll(); };
  return <><Head title="Notifications" sub="Created by the server. Simulated: nothing is sent outside Custody.">{data.some((n: any) => !n.read) && <button className="btn" onClick={() => read()}>Mark all as read</button>}</Head>
    <Card>{data.length ? data.map((n: any) => <Link key={n.id} href={n.link} onClick={() => read(n.id)} className="block border-b border-line py-3 last:border-0 hover:bg-soft"><span className="flex items-center gap-2 text-sm">{!n.read && <Tag tone="blue">New</Tag>}<b>{n.title}</b></span><span className="block text-sm">{n.body}</span><span className="text-xs text-mute">{fmtAt(n.createdAt)}</span></Link>) : <Empty>No notifications yet. Decisions and updates show here.</Empty>}</Card></>;
}
