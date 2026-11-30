"use server";

import { getMaintainerClient } from "@/lib/supabase/admin";
import { applyDiscordPlan, buildDiscordPlan } from "@/lib/discord-sync";

const discordDeps = () => ({ token: process.env.DISCORD_BOT_TOKEN, guildId: process.env.DISCORD_GUILD_ID });

async function maintainerClient() {
  const client = await getMaintainerClient();
  if (!client) throw new Error("Forbidden: Maintainer access required");
  return client;
}

export interface DiscordPreview {
  add: { name: string; role: string }[];
  remove: { name: string; role: string }[];
  notInServer: string[];
  unreadable: string[];
  unlinked: number;
  missingRoles: string[];
}

/** What would change in Discord. Worked out on the server from the members table and the live roles; writes nothing. */
export async function previewDiscordSync(): Promise<{ success: true; preview: DiscordPreview } | { success: false; error: string }> {
  const client = await maintainerClient();
  const built = await buildDiscordPlan(client, discordDeps());
  if (!built.ok) return { success: false, error: built.error };
  const { plan, names } = built;
  const named = (items: { memberId: string; role: string }[]) => items.map((item) => ({ name: names[item.memberId] ?? "Anggota", role: item.role }));
  return {
    success: true,
    preview: {
      add: named(plan.add),
      remove: named(plan.remove),
      notInServer: plan.notInServer.map((id) => names[id] ?? "Anggota"),
      unreadable: plan.unreadable.map((id) => names[id] ?? "Anggota"),
      unlinked: plan.unlinked,
      missingRoles: plan.missingRoles,
    },
  };
}

/** Applies a freshly computed plan (never one sent by the client). */
export async function applyDiscordSync(): Promise<
  { success: boolean; applied: { added: number; removed: number }; failures: { action: "add" | "remove"; name: string; role: string }[] } | { success: false; error: string }
> {
  const client = await maintainerClient();
  const deps = discordDeps();
  const built = await buildDiscordPlan(client, deps);
  if (!built.ok) return { success: false, error: built.error };
  const result = await applyDiscordPlan(built.plan, deps);
  return {
    success: result.failures.length === 0,
    applied: { added: result.added, removed: result.removed },
    failures: result.failures.map((failure) => ({ action: failure.action, name: built.names[failure.memberId] ?? "Anggota", role: failure.role })),
  };
}
