/** Thin Discord REST client for the role sync. The bot token stays server side and is never logged or returned. */
export interface DiscordDeps {
  token: string | undefined;
  guildId: string | undefined;
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
}

const API = "https://discord.com/api/v10";
const TIMEOUT_MS = 10_000;
const MAX_RATE_LIMIT_WAIT_MS = 5_000;
const SNOWFLAKE = /^\d{15,25}$/;

export const discordConfigured = (deps: DiscordDeps): boolean => Boolean(deps.token && deps.guildId && SNOWFLAKE.test(deps.guildId));

const realSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** One request; a single 429 is waited out (capped), anything else is the caller's problem. null = could not reach Discord. */
async function call(method: "GET" | "PUT" | "DELETE", path: string, deps: DiscordDeps): Promise<Response | null> {
  if (!discordConfigured(deps)) return null;
  const run = () =>
    (deps.fetchImpl ?? fetch)(`${API}${path}`, {
      method,
      headers: { Authorization: `Bot ${deps.token}`, "User-Agent": "MuaraAI-Portal", "X-Audit-Log-Reason": "MuaraAI portal role sync" },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  try {
    let response = await run();
    if (response.status === 429) {
      const body = (await response.json().catch(() => ({}))) as { retry_after?: unknown };
      const seconds = typeof body.retry_after === "number" && body.retry_after >= 0 ? body.retry_after : 1;
      await (deps.sleep ?? realSleep)(Math.min(seconds * 1000, MAX_RATE_LIMIT_WAIT_MS));
      response = await run();
    }
    return response;
  } catch {
    return null;
  }
}

/** Role ids of a server member; null when they are not in the server; "error" when it could not be read. */
export async function fetchGuildMemberRoles(userId: string, deps: DiscordDeps): Promise<string[] | null | "error"> {
  if (!SNOWFLAKE.test(userId)) return "error";
  const response = await call("GET", `/guilds/${deps.guildId}/members/${userId}`, deps);
  if (!response) return "error";
  if (response.status === 404) return null;
  if (!response.ok) return "error";
  const body = (await response.json().catch(() => null)) as { roles?: unknown } | null;
  return Array.isArray(body?.roles) ? body.roles.filter((role): role is string => typeof role === "string") : "error";
}

async function changeRole(method: "PUT" | "DELETE", userId: string, roleId: string, deps: DiscordDeps): Promise<boolean> {
  if (!SNOWFLAKE.test(userId) || !SNOWFLAKE.test(roleId)) return false;
  const response = await call(method, `/guilds/${deps.guildId}/members/${userId}/roles/${roleId}`, deps);
  return Boolean(response?.ok);
}

export const addMemberRole = (userId: string, roleId: string, deps: DiscordDeps) => changeRole("PUT", userId, roleId, deps);
export const removeMemberRole = (userId: string, roleId: string, deps: DiscordDeps) => changeRole("DELETE", userId, roleId, deps);
