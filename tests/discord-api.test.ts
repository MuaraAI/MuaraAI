import { describe, expect, it, vi } from "vitest";
import { addMemberRole, discordConfigured, fetchGuildMemberRoles, removeMemberRole } from "../src/lib/discord-api";

const GUILD = "300000000000000001";
const USER = "200000000000000001";
const ROLE = "100000000000000010";
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const deps = (fetchImpl: unknown, extra = {}) => ({ token: "secret-token", guildId: GUILD, fetchImpl: fetchImpl as typeof fetch, sleep: async () => undefined, ...extra });

describe("discord api", () => {
  it("is not configured without a token or a valid guild id", () => {
    expect(discordConfigured({ token: undefined, guildId: GUILD })).toBe(false);
    expect(discordConfigured({ token: "t", guildId: "abc" })).toBe(false);
    expect(discordConfigured({ token: "t", guildId: GUILD })).toBe(true);
  });

  it("reads a member's role ids with the bot token", async () => {
    const fetchImpl = vi.fn(async () => json({ roles: [ROLE, "100000000000000011"] }));
    expect(await fetchGuildMemberRoles(USER, deps(fetchImpl))).toEqual([ROLE, "100000000000000011"]);
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`https://discord.com/api/v10/guilds/${GUILD}/members/${USER}`);
    expect((init.headers as Record<string, string>).Authorization).toBe("Bot secret-token");
  });

  it("tells a missing member (404) from a read failure", async () => {
    expect(await fetchGuildMemberRoles(USER, deps(async () => json({ code: 10007 }, 404)))).toBeNull();
    expect(await fetchGuildMemberRoles(USER, deps(async () => json({}, 500)))).toBe("error");
    expect(await fetchGuildMemberRoles(USER, deps(async () => { throw new Error("boom"); }))).toBe("error");
  });

  it("refuses ids that are not snowflakes without calling Discord", async () => {
    const fetchImpl = vi.fn();
    expect(await fetchGuildMemberRoles("../etc", deps(fetchImpl))).toBe("error");
    expect(await addMemberRole(USER, "x", deps(fetchImpl))).toBe(false);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("waits out one rate limit and retries", async () => {
    const sleep = vi.fn(async () => undefined);
    const fetchImpl = vi.fn().mockResolvedValueOnce(json({ retry_after: 0.5 }, 429)).mockResolvedValueOnce(new Response(null, { status: 204 }));
    expect(await addMemberRole(USER, ROLE, deps(fetchImpl, { sleep }))).toBe(true);
    expect(sleep).toHaveBeenCalledWith(500);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("adds with PUT and removes with DELETE on the role endpoint", async () => {
    const fetchImpl = vi.fn(async () => new Response(null, { status: 204 }));
    expect(await addMemberRole(USER, ROLE, deps(fetchImpl))).toBe(true);
    expect(await removeMemberRole(USER, ROLE, deps(fetchImpl))).toBe(true);
    const calls = fetchImpl.mock.calls as unknown as [string, RequestInit][];
    expect(calls.map(([, init]) => init.method)).toEqual(["PUT", "DELETE"]);
    expect(calls[0][0]).toBe(`https://discord.com/api/v10/guilds/${GUILD}/members/${USER}/roles/${ROLE}`);
  });

  it("reports a failed change as false", async () => {
    expect(await addMemberRole(USER, ROLE, deps(async () => json({ code: 50013 }, 403)))).toBe(false);
  });
});
