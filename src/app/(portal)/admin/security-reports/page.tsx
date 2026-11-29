import React from "react";
import { redirect } from "next/navigation";
import { getMaintainerClient } from "@/lib/supabase/admin";
import { PortalHeader } from "@/components/ui/section";
import ReviewButtons from "./review-buttons";

export const dynamic = "force-dynamic";

type Row = {
  id: string;
  title: string;
  repo: string;
  severity: string;
  description: string;
  steps: string | null;
  status: string;
  created_at: string;
  members: { full_name: string; github_username: string | null } | { full_name: string; github_username: string | null }[] | null;
};

const STATUS_LABEL: Record<string, string> = { submitted: "Menunggu", accepted: "Diterima", rejected: "Ditolak" };

export default async function AdminSecurityReportsPage() {
  const admin = await getMaintainerClient();
  if (!admin) redirect("/dashboard");

  const { data } = await admin
    .from("security_reports")
    .select("id, title, repo, severity, description, steps, status, created_at, members!security_reports_reporter_id_fkey(full_name, github_username)")
    .order("created_at", { ascending: false })
    .limit(200);
  const rows = (data ?? []) as unknown as Row[];

  return (
    <div className="space-y-8">
      <PortalHeader eyebrow="Maintainer workspace" title="Laporan keamanan">
        Laporan privat dari anggota. Hanya laporan yang diterima yang dihitung sebagai target Cybersecurity. Jangan salin isi laporan ke channel publik.
      </PortalHeader>

      {rows.length === 0 ? (
        <p className="text-sm text-secondary">Belum ada laporan.</p>
      ) : (
        <ul className="space-y-4">
          {rows.map((row) => {
            const reporter = Array.isArray(row.members) ? row.members[0] : row.members;
            return (
              <li key={row.id} className="px-card space-y-3 bg-white p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="font-display text-base font-bold text-foreground">{row.title}</h2>
                  <span className="font-mono text-xs text-secondary">{STATUS_LABEL[row.status] ?? row.status}</span>
                </div>
                <p className="font-mono text-xs text-secondary">
                  {row.severity} · {row.repo} · {reporter?.full_name ?? "?"}{reporter?.github_username ? ` (@${reporter.github_username})` : ""} · {new Date(row.created_at).toLocaleDateString("id-ID")}
                </p>
                <p className="whitespace-pre-wrap text-sm text-foreground">{row.description}</p>
                {row.steps && <p className="whitespace-pre-wrap text-sm text-secondary">{row.steps}</p>}
                <ReviewButtons id={row.id} status={row.status} />
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
