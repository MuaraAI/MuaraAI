"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { submitSecurityReport } from "@/app/actions/security-reports";
import { SEVERITIES } from "@/lib/security-reports";

const inputClass = "border-2 border-[#CFE2EE] w-full bg-surface-alt px-3.5 py-2.5 text-sm text-foreground focus:bg-white";
const SEVERITY_LABEL: Record<(typeof SEVERITIES)[number], string> = { critical: "Critical", high: "High", medium: "Medium", low: "Low" };

export default function ReportForm() {
  const router = useRouter();
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ tone: "success" | "error"; text: string } | null>(null);

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    setSaving(true);
    setMessage(null);
    const result = await submitSecurityReport({
      title: data.get("title"),
      repo: data.get("repo"),
      severity: data.get("severity"),
      description: data.get("description"),
      steps: data.get("steps"),
    });
    setSaving(false);
    if (result.success) {
      form.reset();
      setMessage({ tone: "success", text: "Laporan terkirim. Hanya kamu dan maintainer yang bisa melihatnya." });
      router.refresh();
    } else {
      setMessage({ tone: "error", text: result.error ?? "Gagal mengirim laporan." });
    }
  };

  return (
    <form onSubmit={submit} className="px-card space-y-5 bg-white p-6 sm:p-8">
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="title" className="mb-1.5 block text-sm font-medium text-foreground">Judul</label>
          <input id="title" name="title" required minLength={5} maxLength={120} className={inputClass} />
        </div>
        <div>
          <label htmlFor="repo" className="mb-1.5 block text-sm font-medium text-foreground">Repo terdampak</label>
          <input id="repo" name="repo" required maxLength={100} placeholder="mis. ai-web" className={inputClass} />
        </div>
      </div>
      <div>
        <label htmlFor="severity" className="mb-1.5 block text-sm font-medium text-foreground">Tingkat keparahan</label>
        <select id="severity" name="severity" defaultValue="high" className={inputClass}>
          {SEVERITIES.map((severity) => (
            <option key={severity} value={severity}>{SEVERITY_LABEL[severity]}</option>
          ))}
        </select>
      </div>
      <div>
        <label htmlFor="description" className="mb-1.5 block text-sm font-medium text-foreground">Deskripsi temuan</label>
        <textarea id="description" name="description" required minLength={20} maxLength={5000} rows={6} className={inputClass} />
      </div>
      <div>
        <label htmlFor="steps" className="mb-1.5 block text-sm font-medium text-foreground">Langkah reproduksi (opsional)</label>
        <textarea id="steps" name="steps" maxLength={3000} rows={4} className={inputClass} />
      </div>
      {message && (
        <p role={message.tone === "error" ? "alert" : "status"} className={message.tone === "error" ? "text-sm text-rose-800" : "text-sm text-emerald-800"}>
          {message.text}
        </p>
      )}
      <button type="submit" disabled={saving} className="px-btn inline-flex px-5 py-2.5 font-sans text-xs font-bold disabled:opacity-60">
        {saving ? "Mengirim…" : "Kirim laporan"}
      </button>
    </form>
  );
}
