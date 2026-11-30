import type { User } from "@supabase/supabase-js";
import type { PrivilegedClient } from "@/lib/supabase/admin";

const SNOWFLAKE = /^\d{15,25}$/;
const UNIQUE_VIOLATION = "23505";

/** The Discord account linked to a signed-in user, read from the verified session (never from a form). */
export function discordIdentityOf(user: Pick<User, "identities">): { id: string; name: string | null } | null {
  const identity = user.identities?.find((item) => item.provider === "discord");
  if (!identity) return null;
  const data = (identity.identity_data ?? {}) as Record<string, unknown>;
  const claims = (data.custom_claims ?? {}) as Record<string, unknown>;
  const id = [data.provider_id, data.sub, identity.id].find((value): value is string => typeof value === "string" && SNOWFLAKE.test(value));
  if (!id) return null;
  const name = [claims.global_name, data.full_name, data.name].find((value): value is string => typeof value === "string" && value.trim() !== "");
  return { id, name: name?.trim().slice(0, 80) ?? null };
}

/** Stores the Discord id on the member's own row. "conflict" = that Discord account is already linked to another member. */
export async function recordDiscordIdentity(client: PrivilegedClient, user: Pick<User, "id" | "identities">): Promise<"linked" | "conflict" | "none" | "error"> {
  const identity = discordIdentityOf(user);
  if (!identity) return "none";
  const { data, error } = await client
    .from("members")
    .update({ discord_id: identity.id, discord_username: identity.name })
    .eq("id", user.id)
    .select("id");
  if (error) return error.code === UNIQUE_VIOLATION ? "conflict" : "error";
  // No row means this account has no member profile yet; there is nothing to attach the Discord account to.
  return data && data.length > 0 ? "linked" : "none";
}
