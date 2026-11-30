import { describe, expect, it } from "vitest";
import { desiredDiscordRoles, parseDiscordRoleIds, planDiscordSync, type DiscordRoleIds, type DiscordSyncMember, type GuildState } from "../src/lib/discord-roles";

const IDS: DiscordRoleIds = {
  Founder: "100000000000000001",
  Maintainer: "100000000000000003",
  "Head of Builder": "100000000000000004",
  Builder: "100000000000000007",
  Creative: "100000000000000008",
  Member: "100000000000000010",
};

const active = { registration_status: "approved", membership_status: "active", is_active: true };

describe("desiredDiscordRoles", () => {
  it("gives a plain approved builder Builder and Member", () => {
    expect(desiredDiscordRoles({ ...active, divisions: ["builder"] })).toEqual(["Builder", "Member"]);
  });

  it("adds Founder from titles, Maintainer from the hierarchy, and Head of X from head_of", () => {
    const roles = desiredDiscordRoles({ ...active, hierarchy: "maintainer", titles: ["founder"], divisions: ["builder", "creative"], head_of: ["builder"] });
    expect(roles).toEqual(["Founder", "Maintainer", "Head of Builder", "Builder", "Creative", "Member"]);
  });

  it("ignores free-text titles that are not managed roles", () => {
    expect(desiredDiscordRoles({ ...active, titles: ["Wizard"], divisions: ["creative"] })).toEqual(["Creative", "Member"]);
  });

  it("gives nothing to anyone who is not an approved, active member", () => {
    expect(desiredDiscordRoles({ ...active, registration_status: "pending", divisions: ["builder"] })).toEqual([]);
    expect(desiredDiscordRoles({ ...active, membership_status: "exited", divisions: ["builder"] })).toEqual([]);
    expect(desiredDiscordRoles({ ...active, is_active: false, divisions: ["builder"] })).toEqual([]);
  });
});

describe("parseDiscordRoleIds", () => {
  it("keeps valid snowflakes for managed roles and drops everything else", () => {
    expect(parseDiscordRoleIds({ Member: "100000000000000010", Builder: "nope", Wizard: "100000000000000099", Founder: 5 })).toEqual({ Member: "100000000000000010" });
    expect(parseDiscordRoleIds(null)).toEqual({});
  });
});

describe("planDiscordSync", () => {
  const builder: DiscordSyncMember = { id: "m1", discord_id: "200000000000000001", ...active, divisions: ["builder"] };
  const plan = (members: DiscordSyncMember[], guild: Record<string, GuildState>, roleIds = IDS) => planDiscordSync({ members, guild: new Map(Object.entries(guild)), roleIds });

  it("adds the missing roles and leaves roles it does not manage alone", () => {
    const result = plan([builder], { "200000000000000001": ["999999999999999999"] });
    expect(result.add.map((item) => item.role)).toEqual(["Builder", "Member"]);
    expect(result.remove).toEqual([]);
  });

  it("removes managed roles the member should no longer hold", () => {
    const result = plan([builder], { "200000000000000001": [IDS.Builder!, IDS.Member!, IDS.Maintainer!, "999999999999999999"] });
    expect(result.add).toEqual([]);
    expect(result.remove.map((item) => item.role)).toEqual(["Maintainer"]);
  });

  it("strips managed roles from someone who is no longer an approved member", () => {
    const exited = { ...builder, membership_status: "exited" };
    expect(plan([exited], { "200000000000000001": [IDS.Builder!, IDS.Member!] }).remove.map((item) => item.role)).toEqual(["Builder", "Member"]);
  });

  it("skips unlinked, absent and unreadable members instead of guessing", () => {
    const unlinked: DiscordSyncMember = { id: "m2", ...active, divisions: ["builder"] };
    const absent: DiscordSyncMember = { ...builder, id: "m3", discord_id: "200000000000000003" };
    const broken: DiscordSyncMember = { ...builder, id: "m4", discord_id: "200000000000000004" };
    const result = plan([unlinked, absent, broken], { "200000000000000003": null, "200000000000000004": "error" });
    expect(result).toMatchObject({ add: [], remove: [], unlinked: 1, notInServer: ["m3"], unreadable: ["m4"] });
  });

  it("reports roles that have no id in the settings instead of failing", () => {
    const cyber: DiscordSyncMember = { ...builder, divisions: ["cybersecurity"] };
    const result = plan([cyber], { "200000000000000001": [] });
    expect(result.missingRoles).toEqual(["Cybersecurity"]);
    expect(result.add.map((item) => item.role)).toEqual(["Member"]);
  });
});
