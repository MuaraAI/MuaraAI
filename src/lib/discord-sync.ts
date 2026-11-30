import type { PrivilegedClient } from "@/lib/supabase/admin";
import { addMemberRole, discordConfigured, fetchGuildMemberRoles, removeMemberRole, type DiscordDeps } from "./discord-api";
import {
  DISCORD_ROLES_SETTING_KEY,
  parseDiscordRoleIds,
  planDiscordSync,
  type DiscordPlanItem,
  type DiscordSyncMember,
  type DiscordSyncPlan,
  type GuildState,
} from "./discord-roles";

const MEMBER_COLUMNS = "id, full_name, hierarchy, roles, titles, division, divisions, head_of, registration_status, membership_status, is_active, discord_id";
const READ_CONCURRENCY = 5;

export type BuiltPlan = { ok: false; error: string } | { ok: true; plan: DiscordSyncPlan; names: Record<string, string> };

/** Reads the members, the role id map and the live Discord roles, and works out what would change. Never writes. */
export async function buildDiscordPlan(client: PrivilegedClient, deps: DiscordDeps, onlyMemberId?: string): Promise<BuiltPlan> {
  if (!discordConfigured(deps)) return { ok: false, error: "DISCORD_BOT_TOKEN atau DISCORD_GUILD_ID belum diatur di server." };

  const { data: setting } = await client.from("community_settings").select("value").eq("key", DISCORD_ROLES_SETTING_KEY).maybeSingle();
  const roleIds = parseDiscordRoleIds(setting?.value);
  if (Object.keys(roleIds).length === 0) return { ok: false, error: "Peta role Discord belum diatur." };

  const query = client.from("members").select(MEMBER_COLUMNS);
  const { data, error } = await (onlyMemberId ? query.eq("id", onlyMemberId) : query);
  // An empty list would look like "nobody is registered", so a failed read must stop here.
  if (error || !data) return { ok: false, error: "Gagal membaca data anggota." };
  const members = data as (DiscordSyncMember & { full_name?: string | null })[];

  const linked = [...new Set(members.map((member) => member.discord_id?.trim()).filter((id): id is string => Boolean(id)))];
  const guild = new Map<string, GuildState>();
  for (let index = 0; index < linked.length; index += READ_CONCURRENCY) {
    const chunk = linked.slice(index, index + READ_CONCURRENCY);
    const states = await Promise.all(chunk.map((userId) => fetchGuildMemberRoles(userId, deps)));
    chunk.forEach((userId, position) => guild.set(userId, states[position]));
  }

  const names = Object.fromEntries(members.map((member) => [member.id, member.full_name?.trim() || "Anggota"]));
  return { ok: true, plan: planDiscordSync({ members, guild, roleIds }), names };
}

export interface DiscordApplyResult {
  added: number;
  removed: number;
  failures: { action: "add" | "remove"; memberId: string; role: string }[];
}

export async function applyDiscordPlan(plan: DiscordSyncPlan, deps: DiscordDeps): Promise<DiscordApplyResult> {
  const result: DiscordApplyResult = { added: 0, removed: 0, failures: [] };
  const run = async (action: "add" | "remove", items: DiscordPlanItem[]) => {
    for (const item of items) {
      const ok = action === "add" ? await addMemberRole(item.userId, item.roleId, deps) : await removeMemberRole(item.userId, item.roleId, deps);
      if (ok) result[action === "add" ? "added" : "removed"] += 1;
      else result.failures.push({ action, memberId: item.memberId, role: item.role });
    }
  };
  await run("add", plan.add);
  await run("remove", plan.remove);
  return result;
}

/** Best effort for one member (after approval, a role change or a new link). Never throws and never blocks the caller's work. */
export async function syncMemberDiscordRoles(client: PrivilegedClient, deps: DiscordDeps, memberId: string): Promise<void> {
  if (!discordConfigured(deps)) return;
  try {
    const built = await buildDiscordPlan(client, deps, memberId);
    if (built.ok) await applyDiscordPlan(built.plan, deps);
  } catch (error) {
    console.error("[discord:syncMember]", error instanceof Error ? error.message : "unknown error");
  }
}
