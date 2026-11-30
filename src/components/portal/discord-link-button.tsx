"use client";

import React, { useState } from "react";
import { createClient } from "@/lib/supabase/client";

/** Starts "Connect Discord" for the signed-in GitHub account (Supabase links the Discord identity to the same user). */
export default function DiscordLinkButton({ label, failedText }: { label: string; failedText: string }) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  const connect = async () => {
    setBusy(true);
    setFailed(false);
    const { error } = await createClient().auth.linkIdentity({
      provider: "discord",
      options: { redirectTo: `${window.location.origin}/api/auth/callback?next=/dashboard` },
    });
    if (error) {
      setFailed(true);
      setBusy(false);
    }
  };

  return (
    <div className="space-y-2">
      <button type="button" disabled={busy} onClick={connect} className="px-btn inline-flex min-h-11 items-center px-5 py-2.5 text-sm font-semibold disabled:opacity-50">
        {label}
      </button>
      {failed && <p role="alert" className="text-xs text-rose-800">{failedText}</p>}
    </div>
  );
}
