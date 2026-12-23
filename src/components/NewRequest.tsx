"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { api } from "@/lib/api";

export function NewRequest() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const start = async (emergency: boolean) => { setBusy(true); const r = await api("requests", "POST", { emergency }); router.push(`/requests/${r.id}`); };
  return <><button className="btn btn-danger" disabled={busy} onClick={() => start(true)}>Production is broken</button><button className="btn btn-primary" disabled={busy} onClick={() => start(false)}>Request a new key</button></>;
}
