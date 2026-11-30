"use client";

import React, { useState } from "react";
import { applyDiscordSync, previewDiscordSync, type DiscordPreview } from "@/app/actions/discord-sync";
import { useFeedback } from "@/components/ui/feedback";
import Icon from "@/components/ui/icon";

type Result = { tone: "success" | "error"; text: string; failures?: { action: "add" | "remove"; name: string; role: string }[] };

const isEmpty = (preview: DiscordPreview) => preview.add.length + preview.remove.length === 0;

/** Shows what would change in the Discord server roles, and applies it after a confirmation. */
export default function DiscordSyncPanel() {
  const { confirm, notify } = useFeedback();
  const [preview, setPreview] = useState<DiscordPreview | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result | null>(null);

  const load = async () => {
    setBusy(true);
    setResult(null);
    const response = await previewDiscordSync();
    setBusy(false);
    if (response.success) setPreview(response.preview);
    else setResult({ tone: "error", text: response.error });
  };

  const apply = async () => {
    if (!preview) return;
    const ok = await confirm({
      title: "Terapkan perubahan ke Discord?",
      message: `Ini mengubah role di server Discord: ${preview.add.length} role ditambahkan, ${preview.remove.length} role dicabut.`,
      confirmLabel: "Terapkan",
    });
    if (!ok) return;

    setBusy(true);
    const response = await applyDiscordSync();
    if ("error" in response) {
      setBusy(false);
      setResult({ tone: "error", text: response.error });
      return;
    }
    const summary = `${response.applied.added} role ditambahkan, ${response.applied.removed} dicabut.`;
    setResult({ tone: response.success ? "success" : "error", text: response.success ? summary : `${summary} Sebagian gagal:`, failures: response.failures });
    notify({ tone: response.success ? "success" : "error", title: response.success ? "Role Discord tersinkron" : "Sinkron role Discord sebagian gagal", message: summary });

    const refreshed = await previewDiscordSync();
    if (refreshed.success) setPreview(refreshed.preview);
    setBusy(false);
  };

  return (
    <section className="px-card bg-white p-6 sm:p-8 space-y-4" aria-labelledby="discord-sync-title">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 id="discord-sync-title" className="font-display text-base font-bold text-foreground">Role Discord</h2>
          <p className="text-xs text-secondary">Samakan role di server Discord dengan peran di web. Hanya anggota yang sudah menghubungkan Discord yang diubah, dan hanya role yang dikelola portal.</p>
        </div>
        <button
          type="button"
          disabled={busy}
          onClick={load}
          className="px-btn-ghost [--px-off:3px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-foreground disabled:opacity-50"
        >
          <Icon name="sync" className={`h-3.5 w-3.5 text-muara-ocean ${busy ? "animate-spin" : ""}`} />
          <span>{busy ? "Memeriksa..." : "Lihat rencana sinkron"}</span>
        </button>
      </div>

      {result && (
        <div role={result.tone === "error" ? "alert" : "status"} className={`text-sm ${result.tone === "error" ? "text-rose-800" : "text-emerald-800"}`}>
          <p>{result.text}</p>
          {result.failures && result.failures.length > 0 && (
            <ul className="mt-1 list-disc pl-5 text-xs">
              {result.failures.map((failure, index) => (
                <li key={`${failure.action}-${failure.name}-${failure.role}-${index}`}>
                  Gagal {failure.action === "add" ? "menambahkan" : "mencabut"} {failure.role} untuk {failure.name}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {preview && (
        <div className="space-y-3 text-xs">
          {isEmpty(preview) ? (
            <p className="text-sm text-emerald-800">Role Discord sudah sesuai dengan peran di web.</p>
          ) : (
            <>
              {preview.add.length > 0 && (
                <div>
                  <h3 className="font-semibold text-foreground">Akan ditambahkan</h3>
                  <ul className="list-disc pl-5 text-secondary">{preview.add.map((item, index) => <li key={`add-${item.name}-${item.role}-${index}`}>{item.role} untuk {item.name}</li>)}</ul>
                </div>
              )}
              {preview.remove.length > 0 && (
                <div>
                  <h3 className="font-semibold text-foreground">Akan dicabut</h3>
                  <ul className="list-disc pl-5 text-secondary">{preview.remove.map((item, index) => <li key={`remove-${item.name}-${item.role}-${index}`}>{item.role} dari {item.name}</li>)}</ul>
                </div>
              )}
              <button
                type="button"
                disabled={busy}
                onClick={apply}
                className="px-btn inline-flex min-h-11 items-center px-5 py-2.5 text-sm font-semibold disabled:opacity-50"
              >
                Terapkan ke Discord
              </button>
            </>
          )}
          {preview.missingRoles.length > 0 && <p className="text-amber-800">Role belum ada ID-nya di pengaturan, dilewati: {preview.missingRoles.join(", ")}.</p>}
          {preview.notInServer.length > 0 && <p className="text-secondary">Terhubung tapi belum ada di server Discord: {preview.notInServer.join(", ")}.</p>}
          {preview.unreadable.length > 0 && <p className="text-secondary">Tidak terbaca kali ini, dilewati: {preview.unreadable.join(", ")}.</p>}
          <p className="text-secondary">{preview.unlinked} anggota belum menghubungkan Discord.</p>
        </div>
      )}
    </section>
  );
}
