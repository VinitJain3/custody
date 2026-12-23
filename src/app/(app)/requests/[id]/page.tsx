"use client";
import { useParams } from "next/navigation";
import { useApi } from "@/lib/api";
import { Loading } from "@/components/ui";
import { RequestForm } from "@/components/RequestForm";
import { RequestView } from "@/components/RequestView";
import { useState } from "react";

export default function RequestPage() {
  const { id } = useParams<{ id: string }>();
  const { data, error, reload, setData } = useApi(`requests/${id}`);
  const [viewing, setViewing] = useState(false);
  if (!data) return <Loading error={error} />;
  return data.can.edit && !viewing ? <RequestForm key={id + data.request.round + data.request.state} data={data} setData={setData} reload={reload} onView={() => setViewing(true)} /> : <RequestView data={data} reload={reload} onEdit={() => setViewing(false)} />;
}
