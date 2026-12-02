import { describe, expect, it, vi } from "vitest";
import type { PrivilegedClient } from "../src/lib/supabase/admin";
import { applyDiscordPlan, buildDiscordPlan, syncMemberDiscordRoles } from "../src/lib/discord-sync";
import { discordIdentityOf, recordDiscordIdentity } from "../src/lib/discord-link";

const GUILD = "300000000000000001";
const USER = "200000000000000001";
const ROLE_IDS = { Builder: "100000000000000007", Member: "100000000000000010", Maintainer: "100000000000000003" };
const member = { id: "m1", full_name: "Budi", registration_status: "approved", membership_status: "active", is_active: true, divisions: ["builder"], discord_id: USER };

function fakeClient({ settings = ROLE_IDS as unknown, members = [member] as unknown[], membersError = null as unknown } = {}) {
  const from = (table: string) => {
    const builder: Record<string, unknown> = {};
    builder.select = () => builder;
    builder.eq = () => builder;
    builder.maybeSingle = async () => ({ data: table === "community_settings" && settings ? { value: settings } : null });
    builder.then = (resolve: (value: unknown) => unknown) => resolve({ data: membersError ? null : members, error: membersError });
    return builder;
  };
  return { from } as unknown as PrivilegedClient;
}

function fakeDiscord(roles: string[] | null) {
  const calls: { method: string; path: string }[] = [];
  const fetchImpl = vi.fn(async (url: string, init: RequestInit) => {
    const path = new URL(url).pathname.replace("/api/v10", "");
    calls.push({ method: String(init.method), path });
    if (init.method === "GET") return roles === null ? new Response("{}", { status: 404 }) : new Response(JSON.stringify({ roles }), { status: 200 });
    return new Response(null, { status: 204 });
  });
  return { calls, deps: { token: "t", guildId: GUILD, fetchImpl: fetchImpl as unknown as typeof fetch, sleep: async () => undefined } };
}

describe("buildDiscordPlan + applyDiscordPlan", () => {
  it("adds the roles a linked member is missing and keeps the ones they have", async () => {
    const { calls, deps } = fakeDiscord([ROLE_IDS.Member, "999999999999999999"]);
    const built = await buildDiscordPlan(fakeClient(), deps);
    expect(built.ok && built.plan.add.map((item) => item.role)).toEqual(["Builder"]);
    if (!built.ok) throw new Error("expected a plan");
    expect(built.names.m1).toBe("Budi");

    const result = await applyDiscordPlan(built.plan, deps);
    expect(result).toEqual({ added: 1, removed: 0, failures: [] });
    expect(calls.filter((call) => call.method !== "GET")).toEqual([{ method: "PUT", path: `/guilds/${GUILD}/members/${USER}/roles/${ROLE_IDS.Builder}` }]);
  });

  it("removes a managed role the member should not hold", async () => {
    const { calls, deps } = fakeDiscord([ROLE_IDS.Builder, ROLE_IDS.Member, ROLE_IDS.Maintainer]);
    const built = await buildDiscordPlan(fakeClient(), deps);
    if (!built.ok) throw new Error("expected a plan");
    await applyDiscordPlan(built.plan, deps);
    expect(calls.filter((call) => call.method === "DELETE").map((call) => call.path)).toEqual([`/guilds/${GUILD}/members/${USER}/roles/${ROLE_IDS.Maintainer}`]);
  });

  it("stops with a clear error when Discord is not configured, the role map is empty, or members cannot be read", async () => {
    expect(await buildDiscordPlan(fakeClient(), { token: undefined, guildId: GUILD })).toMatchObject({ ok: false });
    expect(await buildDiscordPlan(fakeClient({ settings: null }), fakeDiscord([]).deps)).toMatchObject({ ok: false, error: "Peta role Discord belum diatur." });
    expect(await buildDiscordPlan(fakeClient({ membersError: { message: "boom" } }), fakeDiscord([]).deps)).toMatchObject({ ok: false, error: "Gagal membaca data anggota." });
  });

  it("counts a failed change instead of throwing", async () => {
    const deps = { token: "t", guildId: GUILD, fetchImpl: (async () => new Response("{}", { status: 403 })) as unknown as typeof fetch };
    const result = await applyDiscordPlan({ add: [{ memberId: "m1", userId: USER, role: "Builder", roleId: ROLE_IDS.Builder }], remove: [], notInServer: [], unreadable: [], unlinked: 0, missingRoles: [] }, deps);
    expect(result).toEqual({ added: 0, removed: 0, failures: [{ action: "add", memberId: "m1", role: "Builder" }] });
  });
});

describe("syncMemberDiscordRoles", () => {
  it("applies the changes for one member", async () => {
    const { calls, deps } = fakeDiscord([]);
    await syncMemberDiscordRoles(fakeClient(), deps, "m1");
    expect(calls.filter((call) => call.method === "PUT")).toHaveLength(1);
  });

  it("does nothing when Discord is not configured and never throws", async () => {
    await expect(syncMemberDiscordRoles(fakeClient(), { token: undefined, guildId: undefined }, "m1")).resolves.toBeUndefined();
    const broken = { from: () => { throw new Error("db down"); } } as unknown as PrivilegedClient;
    await expect(syncMemberDiscordRoles(broken, fakeDiscord([]).deps, "m1")).resolves.toBeUndefined();
  });
});

describe("discord identity link", () => {
  const identity = (data: Record<string, unknown>, id = "uuid-not-a-snowflake") => ({ identities: [{ provider: "discord", id, identity_data: data }] }) as unknown as { identities: never[] };

  it("reads the Discord id and display name from the verified session", () => {
    expect(discordIdentityOf(identity({ provider_id: USER, custom_claims: { global_name: "Budi" } }))).toEqual({ id: USER, name: "Budi" });
    expect(discordIdentityOf(identity({ sub: USER, full_name: "budi#0" }))).toEqual({ id: USER, name: "budi#0" });
  });

  it("ignores users without a Discord identity or with an id that is not a snowflake", () => {
    expect(discordIdentityOf({ identities: [{ provider: "github", id: USER, identity_data: {} }] } as never)).toBeNull();
    expect(discordIdentityOf({ identities: undefined } as never)).toBeNull();
    expect(discordIdentityOf(identity({ provider_id: "12" }))).toBeNull();
  });

  it("stores the id on the user's own row and reports a taken account as a conflict", async () => {
    const update = vi.fn(() => ({ eq: () => ({ select: async () => ({ data: [{ id: "u1" }], error: null }) }) }));
    const user = { id: "u1", ...identity({ provider_id: USER }) };
    expect(await recordDiscordIdentity({ from: () => ({ update }) } as unknown as PrivilegedClient, user)).toBe("linked");
    expect(update).toHaveBeenCalledWith({ discord_id: USER, discord_username: null });

    const taken = { from: () => ({ update: () => ({ eq: () => ({ select: async () => ({ data: null, error: { code: "23505" } }) }) }) }) } as unknown as PrivilegedClient;
    expect(await recordDiscordIdentity(taken, user)).toBe("conflict");
    const noRow = { from: () => ({ update: () => ({ eq: () => ({ select: async () => ({ data: [], error: null }) }) }) }) } as unknown as PrivilegedClient;
    expect(await recordDiscordIdentity(noRow, user)).toBe("none");
    expect(await recordDiscordIdentity(taken, { id: "u1", identities: [] } as never)).toBe("none");
  });
});
