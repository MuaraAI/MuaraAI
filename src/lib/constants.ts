export const COOKIE_NAME = "sb-muaraai-auth-token";
export const COOKIE_DOMAIN = ".muaraai.com";

/**
 * True only for muaraai.com and its own subdomains. A suffix test alone would also accept
 * `evilmuaraai.com` or `muaraai.com.attacker.tld`, and the auth cookie domain is derived from it.
 */
export function isMuaraHost(host: string): boolean {
  const name = host.split(":")[0].trim().toLowerCase().replace(/\.$/, "");
  return name === "muaraai.com" || name.endsWith(".muaraai.com");
}

export const SOCIABUZZ_URL = "https://sociabuzz.com/muaraai";

export const GITHUB_ORG_URL = "https://github.com/MuaraAI";

/** The permanent server invite. Also the target of the muaraai.com/discord short link in vercel.json. */
export const DISCORD_INVITE_URL = "https://discord.gg/hu9JtHHxw6";
