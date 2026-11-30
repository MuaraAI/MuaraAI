import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const sql = fs.readFileSync(path.resolve(__dirname, "../supabase/migrations/20261208_member_discord_id.sql"), "utf8");

describe("discord_id migration", () => {
  it("adds a unique, snowflake-shaped, unreadable column", () => {
    expect(sql).toContain("ADD COLUMN IF NOT EXISTS discord_id text");
    expect(sql).toContain("UNIQUE (discord_id)");
    expect(sql).toContain("discord_id ~ '^[0-9]{15,25}$'");
    expect(sql).toContain("REVOKE SELECT (discord_id) ON public.members FROM anon, authenticated");
  });

  // authenticated has table-level INSERT/UPDATE on members, so a column REVOKE is not enough: only the triggers stop a
  // member from pointing their row at someone else's Discord account.
  it("stops members from writing discord_id themselves, on insert and on update", () => {
    expect(sql).toMatch(/harden_member_insert[\s\S]*NEW\.discord_id := NULL/);
    expect(sql).toMatch(/protect_member_privileged_columns[\s\S]*OLD\.discord_id IS DISTINCT FROM NEW\.discord_id/);
  });

  it("seeds the role map without overwriting an edited one", () => {
    expect(sql).toContain("'discord_roles'");
    expect(sql).toContain("ON CONFLICT (key) DO NOTHING");
  });
});
