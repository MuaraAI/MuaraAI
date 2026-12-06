import { createClient } from "@/lib/supabase/server";
import { NextResponse } from "next/server";
import { LOCALE_COOKIE } from "@/lib/locale";
import { siteOrigin } from "@/lib/site-url";
import type { User } from "@supabase/supabase-js";
import { createPrivilegedClient } from "@/lib/supabase/admin";
import { discordIdentityOf, recordDiscordIdentity } from "@/lib/discord-link";
import { syncMemberDiscordRoles } from "@/lib/discord-sync";

const ONE_YEAR_SECONDS = 60 * 60 * 24 * 365;

/** After "Connect Discord": remember the Discord account on the member and give them their roles now. Never fails the sign-in. */
async function linkDiscord(user: User): Promise<"linked" | "conflict" | null> {
  if (!discordIdentityOf(user)) return null;
  try {
    const client = await createPrivilegedClient();
    const outcome = await recordDiscordIdentity(client, user);
    if (outcome === "linked") {
      await syncMemberDiscordRoles(client, { token: process.env.DISCORD_BOT_TOKEN, guildId: process.env.DISCORD_GUILD_ID }, user.id);
    }
    return outcome === "linked" || outcome === "conflict" ? outcome : null;
  } catch (error) {
    console.error("[auth:linkDiscord]", error instanceof Error ? error.message : "unknown error");
    return null;
  }
}

export async function GET(request: Request) {
  const requestUrl = new URL(request.url);
  const code = requestUrl.searchParams.get("code");
  const next = requestUrl.searchParams.get("next");
  // Only the exact English form path switches language; any other next value for a new account is ignored.
  const english = next === "/en/onboarding";
  // The member portal has no /en URLs, so remember the language the applicant came in with.
  const redirectTo = (target: string) => {
    const response = NextResponse.redirect(`${siteOrigin(requestUrl)}${target}`);
    if (english) response.cookies.set(LOCALE_COOKIE, "en", { path: "/", maxAge: ONE_YEAR_SECONDS, sameSite: "lax" });
    return response;
  };

  if (code) {
    const supabase = await createClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);

    if (!error) {
      const {
        data: { user },
      } = await supabase.auth.getUser();

      if (user) {
        // Only GitHub signs people in. Discord is linked to an existing GitHub account and is never a way in on its own.
        // app_metadata.provider cannot tell them apart: Supabase sets it to the provider of the latest sign-in, which is
        // "discord" right after linking. The account itself can: it must have a GitHub identity.
        if (Array.isArray(user.identities) && !user.identities.some((identity) => identity.provider === "github")) {
          await supabase.auth.signOut();
          return redirectTo("/login?error=oauth_failed");
        }
        const discord = await linkDiscord(user);

        // Check member profile
        const { data: member } = await supabase
          .from("members")
          .select("id, registration_status, github_username")
          .eq("id", user.id)
          .maybeSingle();

        if (member) {
          // Every existing member, including pending and rejected users, enters
          // the dashboard. The dashboard renders the correct locked/status UI.
          const target = next && next.startsWith("/") && !next.startsWith("//") ? next : "/dashboard";
          return redirectTo(discord ? `/dashboard?discord=${discord}` : target);
        }

        // A GitHub account without a member profile has just signed in: it applies for membership inside the dashboard.
        return redirectTo("/dashboard");
      }
    }
  }

  // Any failure goes to the login page (never back to the form), so a failing sign-in can not loop.
  return redirectTo("/login?error=oauth_failed");
}
