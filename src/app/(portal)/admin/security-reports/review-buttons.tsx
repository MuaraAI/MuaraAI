"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { reviewSecurityReport } from "@/app/actions/security-reports";

export default function ReviewButtons({ id, status }: { id: string; status: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const decide = async (decision: "accepted" | "rejected") => {
    setBusy(true);
    setError(null);
    const result = await reviewSecurityReport(id, decision);
    setBusy(false);
    if (result.success) router.refresh();
    else setError(result.error ?? "Gagal menyimpan.");
  };

  return (
    <div className="flex flex-wrap items-center gap-2">
      <button type="button" disabled={busy || status === "accepted"} onClick={() => decide("accepted")} className="px-btn px-3 py-1.5 font-sans text-xs font-bold disabled:opacity-50">Terima</button>
      <button type="button" disabled={busy || status === "rejected"} onClick={() => decide("rejected")} className="px-btn-ghost px-3 py-1.5 font-sans text-xs font-bold disabled:opacity-50">Tolak</button>
      {error && <span role="alert" className="text-xs text-rose-800">{error}</span>}
    </div>
  );
}
