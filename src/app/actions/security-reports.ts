"use server";

import { createClient } from "@/lib/supabase/server";
import { createPrivilegedClient } from "@/lib/supabase/admin";
import { isMaintainer } from "@/lib/guards";
import { notifyMaintainers } from "@/lib/notify";
import { validateReport } from "@/lib/security-reports";

const GENERIC_ERROR = "Terjadi kesalahan pada server. Silakan coba lagi.";
const DAILY_LIMIT = 10;

/** An approved, active member files a private report. Nothing of its content leaves the database. */
export async function submitSecurityReport(input: unknown): Promise<{ success: boolean; error?: string }> {
  const checked = validateReport(input);
  if (!checked.ok) return { success: false, error: checked.error };

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { success: false, error: "Silakan masuk dulu." };

  const admin = await createPrivilegedClient();
  const { data: member } = await admin.from("members").select("registration_status, membership_status").eq("id", user.id).maybeSingle();
  if (member?.registration_status !== "approved" || member?.membership_status !== "active") {
    return { success: false, error: "Hanya anggota aktif yang bisa mengirim laporan." };
  }

  const since = new Date(Date.now() - 24 * 3_600_000).toISOString();
  const { count, error: countError } = await admin
    .from("security_reports")
    .select("id", { count: "exact", head: true })
    .eq("reporter_id", user.id)
    .gte("created_at", since);
  if (countError) {
    console.error("[security-reports] count failed");
    return { success: false, error: GENERIC_ERROR };
  }
  if ((count ?? 0) >= DAILY_LIMIT) return { success: false, error: "Batas laporan harian tercapai. Coba lagi besok." };

  const { error } = await admin.from("security_reports").insert({ reporter_id: user.id, ...checked.value });
  if (error) {
    console.error("[security-reports] insert failed");
    return { success: false, error: GENERIC_ERROR };
  }

  // The alert says only that a report exists: severity, repo and details stay in the database.
  await notifyMaintainers("Laporan keamanan baru", "Ada laporan keamanan baru. Buka /admin/security-reports untuk meninjau.").catch(() => undefined);
  return { success: true };
}

/** A maintainer accepts or rejects a report. Only accepted reports count toward the Cybersecurity target. */
export async function reviewSecurityReport(id: string, decision: "accepted" | "rejected"): Promise<{ success: boolean; error?: string }> {
  if (typeof id !== "string" || !/^[0-9a-f-]{36}$/i.test(id) || (decision !== "accepted" && decision !== "rejected")) {
    return { success: false, error: "Permintaan tidak valid." };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { success: false, error: "Silakan masuk dulu." };

  const { data: caller } = await supabase.from("members").select("hierarchy, roles").eq("id", user.id).maybeSingle();
  if (!isMaintainer(caller)) return { success: false, error: "Hanya maintainer yang bisa meninjau laporan." };

  const admin = await createPrivilegedClient();
  const { error } = await admin
    .from("security_reports")
    .update({ status: decision, reviewed_by: user.id, reviewed_at: new Date().toISOString() })
    .eq("id", id);
  if (error) {
    console.error("[security-reports] review failed");
    return { success: false, error: GENERIC_ERROR };
  }
  return { success: true };
}
