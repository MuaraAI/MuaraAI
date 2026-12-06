"use server";

import { createClient } from "@/lib/supabase/server";
import { createPrivilegedClient } from "@/lib/supabase/admin";
import { isMaintainer } from "@/lib/guards";
import { escapeHtml } from "@/lib/notify";
import { fetchMemberOrgCommits } from "@/lib/github-sync";
import { POSITIONS_SETTING_KEY, normalizePositions, parsePositions, type PositionsConfig } from "@/lib/positions";
import { applyRole, hierarchyFor, roleBadges, validateRoleChange } from "@/lib/structure";
import { desiredTeams, planTeamSync, type SyncPlan } from "@/lib/github-teams";
import { addTeamMember, createTeam, fetchOrgTeams, removeTeamMember } from "@/lib/github-org";
import { isValidTierMultipliers, serializeRules, type ContributionRules } from "@/lib/contributions/rules";
import { runContributionSync } from "@/lib/contributions/engine";
import { discordConfigured } from "@/lib/discord-api";
import { syncMemberDiscordRoles } from "@/lib/discord-sync";
import { buildSupabaseDeps } from "@/lib/contributions/supabase-deps";
import { Resend } from "resend";

async function assertMaintainer() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) throw new Error("Unauthorized");

  const { data: member } = await supabase
    .from("members")
    .select("id, hierarchy, roles")
    .eq("id", user.id)
    .single();

  if (!isMaintainer(member)) {
    throw new Error("Forbidden: Maintainer access required");
  }

  return { supabase, user };
}

// Never surface raw DB/provider error strings to the client; log details server-side.
const GENERIC_ERROR = "Terjadi kesalahan pada server. Silakan coba lagi.";

/** Best effort: give one member their Discord roles after approval or a role change. Never fails the action. */
async function syncDiscordFor(memberId: string) {
  const deps = { token: process.env.DISCORD_BOT_TOKEN, guildId: process.env.DISCORD_GUILD_ID };
  if (!discordConfigured(deps)) return;
  try {
    await syncMemberDiscordRoles(await createPrivilegedClient(), deps, memberId);
  } catch (error) {
    console.error("[admin:discordSync]", error instanceof Error ? error.message : "unknown error");
  }
}

// 1. Approve applicant & invite to GitHub Org
export async function approveApplicant(memberId: string) {
  const { supabase, user } = await assertMaintainer();

  // email is a private column: read it with the service-role client (caller already verified as maintainer).
  const privileged = await createPrivilegedClient();
  const { data: member, error: fetchErr } = await privileged
    .from("members")
    .select("id, github_username, email, full_name, registration_status, membership_status, reapply_blocked, membership_started_at")
    .eq("id", memberId)
    .single();

  if (fetchErr || !member) {
    return { success: false, error: "Member not found" };
  }

  if (member.reapply_blocked || member.membership_status === "exited") {
    return { success: false, error: "Member ini sudah pernah keluar dan tidak dapat di-approve ulang." };
  }

  if (member.registration_status !== "pending") {
    return { success: false, error: "Pendaftar ini tidak lagi berada dalam status pending." };
  }

  // Update DB status to approved without resetting the original start date
  const { error: updateErr } = await supabase
    .from("members")
    .update({
      registration_status: "approved",
      membership_status: "active",
      is_active: true,
      membership_started_at: member.membership_started_at ?? new Date().toISOString(),
      reviewed_by: user.id,
      reviewed_at: new Date().toISOString(),
    })
    .eq("id", memberId);

  if (updateErr) {
    console.error("[admin:approveApplicant]", updateErr.message);
    return { success: false, error: GENERIC_ERROR };
  }

  // Auto invite to GitHub Organization via API. A failed invite must not fail the
  // approval (the member is already active), but it has to be visible in the logs:
  // without an ok check a 403/404 reads exactly like a successful invite.
  const ghToken = process.env.GITHUB_ORG_TOKEN;
  if (ghToken && member.github_username) {
    try {
      const res = await fetch(
        `https://api.github.com/orgs/MuaraAI/memberships/${member.github_username}`,
        {
          method: "PUT",
          headers: {
            Authorization: `Bearer ${ghToken}`,
            Accept: "application/vnd.github.v3+json",
            "User-Agent": "MuaraAI-Web-Portal",
          },
          body: JSON.stringify({ role: "member" }),
        }
      );
      if (!res.ok) {
        console.error(
          `[admin:approveApplicant] GitHub org invite for ${member.github_username} failed: HTTP ${res.status}`
        );
      }
    } catch (e) {
      console.error("GitHub Org invite failed:", e);
    }
  }

  await syncDiscordFor(memberId);

  // Send congratulations email via Resend if email exists
  const resendApiKey = process.env.RESEND_API_KEY;
  if (resendApiKey && member.email) {
    try {
      const resend = new Resend(resendApiKey);
      await resend.emails.send({
        from: "Muara AI <admin@muaraai.com>",
        to: member.email,
        subject: "Kamu resmi bagian dari MuaraAI",
        html: `<p>Halo ${escapeHtml(member.full_name ?? "")},</p><p>Karya kamu sudah kami review dan kami senang kamu bergabung. Tiga langkah awalnya:</p><ol><li>Terima undangan GitHub org MuaraAI (cek email atau notifikasi GitHub @${escapeHtml(member.github_username ?? "")}).</li><li>Buka dashboard: <a href="https://muaraai.com/dashboard">muaraai.com/dashboard</a></li><li>Pilih repo yang sudah ada, bikin branch baru, lalu buka Pull Request pertamamu.</li></ol><p>Semua kontribusi lewat PR dan direview anggota lain. Kalau bingung mulai dari mana, tanya saja di sesi Discord mingguan.</p><p>Salam,<br/>Tim MuaraAI</p>`,
      });
    } catch (e) {
      console.error("Resend email failed:", e);
    }
  }

  return { success: true };
}

// 2. Reject applicant
export async function rejectApplicant(memberId: string, reason?: string) {
  const { supabase, user } = await assertMaintainer();

  const cleanedReason = reason?.trim() || "Berkas Proof of Work belum memenuhi kriteria komunitas.";

  const { error } = await supabase
    .from("members")
    .update({
      registration_status: "rejected",
      rejection_reason: cleanedReason,
      reviewed_by: user.id,
      reviewed_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq("id", memberId);

  if (error) {
    console.error("[admin:rejectApplicant]", error.message);
    return { success: false, error: GENERIC_ERROR };
  }
  return { success: true };
}

// 4. Publish Material
export async function publishMaterial(data: {
  title: string;
  description: string;
  resourceUrl: string;
  coverUrl?: string;
  division: string;
}) {
  const { supabase, user } = await assertMaintainer();

  const { error } = await supabase.from("learning_materials").insert({
    title: data.title,
    description: data.description,
    resource_url: data.resourceUrl,
    cover_url: data.coverUrl || null,
    division: data.division,
    created_by: user.id,
  });

  if (error) {
    console.error("[admin:publishMaterial]", error.message);
    return { success: false, error: GENERIC_ERROR };
  }
  return { success: true };
}

// 6. Create Achievement
export async function addAchievement(data: {
  title: string;
  issuer: string;
  issueDate: string;
  imageUrl: string;
  credentialUrl?: string;
  recipientNames: string[];
}) {
  const { supabase } = await assertMaintainer();

  const { error } = await supabase.from("achievements").insert({
    title: data.title,
    issuer: data.issuer,
    issue_date: data.issueDate,
    image_url: data.imageUrl,
    credential_url: data.credentialUrl || null,
    recipient_names: data.recipientNames,
  });

  if (error) {
    console.error("[admin:addAchievement]", error.message);
    return { success: false, error: GENERIC_ERROR };
  }
  return { success: true };
}

// 7. Toggle Member Status (Blacklist)
export async function toggleMemberActive(memberId: string, isActive: boolean) {
  const { supabase } = await assertMaintainer();

  const { error } = await supabase
    .from("members")
    .update({ is_active: isActive })
    .eq("id", memberId);

  if (error) {
    console.error("[admin:toggleMemberActive]", error.message);
    return { success: false, error: GENERIC_ERROR };
  }
  return { success: true };
}

// 8. Set a member's access, divisions, the divisions they lead and their positions
//    (keeps the legacy roles list and hierarchy in step: database access is decided by either)
export async function setMemberRole(memberId: string, input: unknown) {
  const { supabase } = await assertMaintainer();

  const { data: positionsSetting } = await supabase.from("community_settings").select("value").eq("key", POSITIONS_SETTING_KEY).maybeSingle();
  const positions = parsePositions(positionsSetting?.value);
  if (!positions) return { success: false, error: "Daftar posisi resmi belum diatur." };

  const parsed = validateRoleChange(input, positions);
  if (!parsed.ok) return { success: false, error: parsed.error };
  const change = parsed.value;

  const { data: target } = await supabase.from("members").select("id, hierarchy, roles, titles").eq("id", memberId).maybeSingle();
  if (!target) return { success: false, error: "Anggota tidak ditemukan." };

  // Never leave the community without a maintainer: access is decided by hierarchy OR the roles list.
  if (isMaintainer(target) && !change.maintainer) {
    const { data: current } = await supabase.from("members").select("id").or("hierarchy.eq.maintainer,roles.cs.{maintainer}");
    if ((current ?? []).filter((row) => row.id !== memberId).length === 0) {
      return { success: false, error: "Tidak bisa menurunkan maintainer terakhir." };
    }
  }

  const hierarchy = hierarchyFor(target.hierarchy, change);
  // Maintainer and Head of X are worked out from the data, so they never live in the free-text titles (Founder/Co-Founder stay).
  const titles = (target.titles ?? []).filter((title: string) => !/^(maintainer|head of .+)$/i.test(title.trim()));
  const next = { hierarchy, titles, roles: applyRole(target.roles, change), head_of: change.headOf };
  const { error } = await supabase
    .from("members")
    .update({
      ...next,
      division: change.primary,
      divisions: change.divisions,
      tracks: change.tracks,
      // The first listed position is the primary one, in the primary division where possible.
      track: change.tracks[0] ?? null,
      role_title: roleBadges({ ...next, division: change.primary, divisions: change.divisions })[0] ?? "Member",
    })
    .eq("id", memberId);

  if (error) {
    console.error("[admin:setMemberRole]", error.message);
    return { success: false, error: GENERIC_ERROR };
  }
  await syncDiscordFor(memberId);
  return { success: true };
}

// 8b. GitHub org teams: what would change (read-only), and doing it.
//     The plan is always worked out on the server from the members table and GitHub, never taken from the client.
type TeamSyncState = { error: string } | { error?: undefined; token: string; ids: Record<string, number>; plan: SyncPlan };

async function loadTeamSyncState(): Promise<TeamSyncState> {
  const { supabase } = await assertMaintainer();
  const token = process.env.GITHUB_ORG_TOKEN;
  if (!token) return { error: "GITHUB_ORG_TOKEN belum diatur di server." };

  const { data, error } = await supabase
    .from("members")
    .select("github_username, registration_status, membership_status, is_active, hierarchy, roles, titles, division, divisions, head_of");
  // An empty members list would look like "nobody is registered", so a failed read must stop here.
  if (error || !data) {
    console.error("[admin:teamSyncMembers]", error?.message ?? "no data");
    return { error: "Gagal membaca data anggota. Coba lagi." };
  }
  const members = data;
  // Only people who were once approved can be taken out of a team (e.g. they left or were deactivated).
  // Someone who is still pending or was rejected is left alone: they may simply be an existing GitHub team member who is registering.
  const known = new Set(
    members
      .filter((member) => member.registration_status === "approved")
      .map((member) => member.github_username?.trim().toLowerCase())
      .filter((name): name is string => Boolean(name)),
  );

  const { teams, ids } = await fetchOrgTeams(token);
  return { token, ids, plan: planTeamSync({ desired: desiredTeams(members), current: teams, known }) };
}

export async function previewTeamSync(): Promise<{ success: true; plan: SyncPlan } | { success: false; error: string }> {
  const state: TeamSyncState = await loadTeamSyncState().catch((error: unknown) => {
    if (error instanceof Error && error.message.startsWith("Forbidden")) throw error;
    console.error("[admin:previewTeamSync]", error instanceof Error ? error.message : "unknown error");
    return { error: "Gagal membaca tim GitHub. Coba lagi." };
  });
  return state.error !== undefined ? { success: false, error: state.error } : { success: true, plan: state.plan };
}

export interface TeamSyncFailure {
  action: "create" | "add" | "remove";
  team: string;
  user?: string;
}

export async function applyTeamSync(): Promise<
  { success: boolean; applied: { created: number; added: number; invited: number; removed: number }; failures: TeamSyncFailure[] } | { success: false; error: string }
> {
  const state: TeamSyncState = await loadTeamSyncState().catch((error: unknown) => {
    if (error instanceof Error && error.message.startsWith("Forbidden")) throw error;
    console.error("[admin:applyTeamSync]", error instanceof Error ? error.message : "unknown error");
    return { error: "Gagal membaca tim GitHub. Coba lagi." };
  });
  if (state.error !== undefined) return { success: false, error: state.error };

  const { token, plan } = state;
  const ids = { ...state.ids };
  const failures: TeamSyncFailure[] = [];
  const uncreated = new Set<string>();
  const applied = { created: 0, added: 0, invited: 0, removed: 0 };
  const attempt = async (failure: TeamSyncFailure, run: () => Promise<unknown>) => {
    try {
      await run();
      return true;
    } catch (error) {
      console.error(`[admin:applyTeamSync:${failure.action}]`, error instanceof Error ? error.message : "unknown error");
      failures.push(failure);
      return false;
    }
  };

  for (const { slug, parent } of plan.create) {
    const parentId = ids[parent];
    const created = parentId !== undefined && (await attempt({ action: "create", team: slug }, async () => { ids[slug] = await createTeam(token, slug, parentId); }));
    if (created) applied.created += 1;
    else {
      uncreated.add(slug);
      if (parentId === undefined) failures.push({ action: "create", team: slug });
    }
  }
  for (const { team, user } of plan.add) {
    if (uncreated.has(team)) continue;
    const outcome: { state: "active" | "pending" } = { state: "active" };
    if (await attempt({ action: "add", team, user }, async () => { outcome.state = await addTeamMember(token, team, user); })) {
      applied[outcome.state === "pending" ? "invited" : "added"] += 1;
    }
  }
  for (const { team, user } of plan.remove) {
    if (await attempt({ action: "remove", team, user }, () => removeTeamMember(token, team, user))) applied.removed += 1;
  }

  return { success: failures.length === 0, applied, failures };
}

// 9. Update the official positions per division (does not touch existing members)
export async function updatePositions(data: PositionsConfig) {
  const { supabase } = await assertMaintainer();

  const normalized = normalizePositions(data);
  if (!normalized) {
    return { success: false, error: "Setiap divisi harus punya minimal satu posisi." };
  }

  const { error } = await supabase.from("community_settings").upsert(
    {
      key: POSITIONS_SETTING_KEY,
      value: normalized,
      description: "Official positions per division (editable by maintainers)",
      updated_at: new Date().toISOString(),
    },
    { onConflict: "key" }
  );

  if (error) {
    console.error("[admin:updatePositions]", error.message);
    return { success: false, error: GENERIC_ERROR };
  }
  return { success: true };
}

const RULE_LIMIT = 1000;
const isRuleCount = (value: unknown) => typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= RULE_LIMIT;

function validateContributionRules(data: ContributionRules): string | null {
  if (!data || !["dry_run", "warn_only", "full"].includes(data.enforcement)) return "Mode penegakan tidak valid.";
  if (typeof data.org !== "string" || !/^[A-Za-z0-9-]{1,39}$/.test(data.org)) return "Nama org tidak valid.";
  if (typeof data.newWorkLabel !== "string" || !/^[A-Za-z0-9 _-]{1,50}$/.test(data.newWorkLabel.trim())) return "Label karya tidak valid.";
  const numbers = [
    data.builder?.mergedPrs,
    data.builder?.commits,
    data.builder?.newRepos,
    data.creative?.newWorks,
    data.cybersecurity?.mergedPrs,
    data.cybersecurity?.reports,
    data.secondaryTasks,
  ];
  if (!numbers.every(isRuleCount)) return `Nilai target harus bilangan bulat 0–${RULE_LIMIT}.`;
  return isValidTierMultipliers(data.tierMultipliers) ? null : "Pengali tier harus naik berurutan (lebih dari 1, maksimal 10).";
}

// 9b. Update the monthly contribution quota and enforcement mode
export async function updateContributionRules(data: ContributionRules) {
  const { supabase } = await assertMaintainer();

  const problem = validateContributionRules(data);
  if (problem) return { success: false, error: problem };

  const { error } = await supabase.from("community_settings").upsert(
    {
      key: "contribution_rules",
      value: serializeRules({ ...data, newWorkLabel: data.newWorkLabel.trim() }),
      description: "Monthly contribution quota and enforcement mode (editable by maintainers)",
      updated_at: new Date().toISOString(),
    },
    { onConflict: "key" }
  );

  if (error) {
    console.error("[admin:updateContributionRules]", error.message);
    return { success: false, error: GENERIC_ERROR };
  }
  return { success: true };
}

// 9c. Refresh contribution statistics now. Never evaluates, warns, or removes anyone.
export async function syncContributionsNow() {
  await assertMaintainer();

  try {
    const client = await createPrivilegedClient();
    const summary = await runContributionSync(buildSupabaseDeps(client, { token: process.env.GITHUB_ORG_TOKEN }), { evaluate: false });
    return { success: true, summary: { synced: summary.synced, skipped: summary.skipped } };
  } catch (error) {
    console.error("[admin:syncContributionsNow]", error instanceof Error ? error.message : "unknown error");
    return { success: false, error: GENERIC_ERROR };
  }
}

// 8. Synchronize GitHub commits across all repos in org:MuaraAI
export async function syncOrgCommits() {
  const { supabase } = await assertMaintainer();

  const { data: members, error } = await supabase
    .from("members")
    .select("id, github_username, total_commits")
    .eq("registration_status", "approved");

  if (error || !members) {
    return { success: false, error: error?.message || "Gagal memuat anggota." };
  }

  const updated: { id: string; username: string; commits: number }[] = [];
  const failed: { id: string; username: string }[] = [];

  for (const m of members) {
    if (!m.github_username) continue;
    const count = await fetchMemberOrgCommits(m.github_username);
    // `null` means GitHub did not answer (rate limit, network, auth). Keep the
    // stored count instead of overwriting it with 0.
    if (count === null) {
      failed.push({ id: m.id, username: m.github_username });
      continue;
    }
    const { error: updateError } = await supabase
      .from("members")
      .update({ total_commits: count, updated_at: new Date().toISOString() })
      .eq("id", m.id);
    if (updateError) {
      console.error(`[admin:syncOrgCommits] update ${m.github_username}:`, updateError.message);
      failed.push({ id: m.id, username: m.github_username });
      continue;
    }
    updated.push({ id: m.id, username: m.github_username, commits: count });
  }

  return { success: true, count: updated.length, updated, failed };
}
