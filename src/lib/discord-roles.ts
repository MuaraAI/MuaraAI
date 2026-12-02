import { isMaintainer } from "@/lib/guards";
import { DIVISION_NAMES, divisionsOf, headOf, type RoleSubject } from "@/lib/structure";

/**
 * Decides which Discord roles each member should have (pure functions); src/lib/discord-api.ts talks to Discord.
 * Only the managed roles below are ever added or removed. Other roles (the bots, anything added by hand) and people
 * who have not linked a Discord account are never touched.
 *
 * "Member" is deliberately NOT managed: it is the public role every joiner gets from an auto-role bot (it lets them
 * type in the public channels). A real Muara member is recognised by a division role (Builder, Creative, Cybersecurity).
 */
export const MANAGED_DISCORD_ROLES = [
  "Founder",
  "Co-Founder",
  "Maintainer",
  "Head of Builder",
  "Head of Creative",
  "Head of Cybersecurity",
  "Builder",
  "Creative",
  "Cybersecurity",
] as const;

export type DiscordRoleName = (typeof MANAGED_DISCORD_ROLES)[number];
export type DiscordRoleIds = Partial<Record<DiscordRoleName, string>>;

export const DISCORD_ROLES_SETTING_KEY = "discord_roles";
const SNOWFLAKE = /^\d{15,25}$/;
const HONORIFICS = ["Founder", "Co-Founder"] as const;

export type DiscordSubject = RoleSubject & {
  registration_status?: string | null;
  membership_status?: string | null;
  is_active?: boolean | null;
};

export interface DiscordSyncMember extends DiscordSubject {
  id: string;
  discord_id?: string | null;
}

/** Role id per managed role name; anything that is not a snowflake string is dropped. */
export function parseDiscordRoleIds(value: unknown): DiscordRoleIds {
  if (!value || typeof value !== "object") return {};
  const source = value as Record<string, unknown>;
  const ids: DiscordRoleIds = {};
  for (const name of MANAGED_DISCORD_ROLES) {
    const id = source[name];
    if (typeof id === "string" && SNOWFLAKE.test(id)) ids[name] = id;
  }
  return ids;
}

/** Only approved, active members hold roles; everyone else should hold none of the managed ones. */
export function desiredDiscordRoles(person: DiscordSubject): DiscordRoleName[] {
  if (person.registration_status !== "approved" || person.membership_status !== "active" || person.is_active !== true) return [];
  const titles = new Set((person.titles ?? []).map((title) => title.trim().toLowerCase()));
  return [
    ...HONORIFICS.filter((honorific) => titles.has(honorific.toLowerCase())),
    ...(isMaintainer(person) ? (["Maintainer"] as const) : []),
    ...headOf(person).map((division) => `Head of ${DIVISION_NAMES[division]}` as DiscordRoleName),
    ...divisionsOf(person).map((division) => DIVISION_NAMES[division] as DiscordRoleName),
  ];
}

/** Role ids a Discord account holds; null = not in the server; "error" = could not be read (skip, never guess). */
export type GuildState = string[] | null | "error";

export interface DiscordPlanItem {
  memberId: string;
  userId: string;
  role: DiscordRoleName;
  roleId: string;
}

export interface DiscordSyncPlan {
  add: DiscordPlanItem[];
  remove: DiscordPlanItem[];
  /** Linked members who are not in the Discord server. */
  notInServer: string[];
  /** Linked members whose roles could not be read this time; skipped. */
  unreadable: string[];
  /** Members without a linked Discord account. */
  unlinked: number;
  /** Roles someone should hold but that have no id in the settings. */
  missingRoles: DiscordRoleName[];
}

export function planDiscordSync({
  members,
  guild,
  roleIds,
}: {
  members: DiscordSyncMember[];
  guild: Map<string, GuildState>;
  roleIds: DiscordRoleIds;
}): DiscordSyncPlan {
  const plan: DiscordSyncPlan = { add: [], remove: [], notInServer: [], unreadable: [], unlinked: 0, missingRoles: [] };

  for (const member of members) {
    const userId = member.discord_id?.trim();
    if (!userId) {
      plan.unlinked += 1;
      continue;
    }
    const state = guild.get(userId);
    if (state === undefined || state === "error") {
      plan.unreadable.push(member.id);
      continue;
    }
    if (state === null) {
      plan.notInServer.push(member.id);
      continue;
    }

    const have = new Set(state);
    const wanted = new Set(desiredDiscordRoles(member));
    for (const role of MANAGED_DISCORD_ROLES) {
      const roleId = roleIds[role];
      if (!roleId) {
        if (wanted.has(role) && !plan.missingRoles.includes(role)) plan.missingRoles.push(role);
        continue;
      }
      const item = { memberId: member.id, userId, role, roleId };
      if (wanted.has(role) && !have.has(roleId)) plan.add.push(item);
      if (!wanted.has(role) && have.has(roleId)) plan.remove.push(item);
    }
  }

  return plan;
}
