import React from "react";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { PortalHeader } from "@/components/ui/section";
import ReportForm from "./report-form";

export const dynamic = "force-dynamic";

const STATUS_LABEL: Record<string, string> = { submitted: "Menunggu ditinjau", accepted: "Diterima", rejected: "Ditolak" };

export default async function SecurityReportPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  // Row level security limits this list to the member's own reports.
  const { data: reports } = await supabase
    .from("security_reports")
    .select("id, title, repo, severity, status, created_at")
    .eq("reporter_id", user.id)
    .order("created_at", { ascending: false })
    .limit(50);

  return (
    <div className="space-y-8">
      <PortalHeader eyebrow="Cybersecurity" title="Laporan keamanan">
        Temuan serius (celah yang bisa dieksploitasi, secret yang bocor) wajib dilaporkan di sini, bukan lewat pull request publik. Temuan biasa yang tidak berbahaya cukup lewat PR. Laporan bersifat privat: hanya kamu dan maintainer yang bisa melihatnya, dan hanya laporan yang diterima yang dihitung sebagai target bulanan Cybersecurity.
      </PortalHeader>

      <ReportForm />

      <section className="space-y-3">
        <h2 className="font-display text-lg font-bold text-foreground">Laporanmu</h2>
        {(reports ?? []).length === 0 ? (
          <p className="text-sm text-secondary">Belum ada laporan.</p>
        ) : (
          <ul className="space-y-2">
            {(reports ?? []).map((report) => (
              <li key={report.id} className="px-frame flex flex-wrap items-center justify-between gap-2 bg-white p-4 text-sm">
                <span className="font-medium text-foreground">{report.title} <span className="font-mono text-xs text-secondary">· {report.repo} · {report.severity}</span></span>
                <span className="font-mono text-xs text-secondary">{STATUS_LABEL[report.status] ?? report.status}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
