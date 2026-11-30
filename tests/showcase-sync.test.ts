import { describe, expect, it, vi } from "vitest";
import type { PrivilegedClient } from "../src/lib/supabase/admin";
import { fetchOrgRepoMeta, syncShowcaseRepos } from "../src/lib/showcase-sync";

const github = (name: string, over: Record<string, unknown> = {}) => ({ name, html_url: `https://github.com/MuaraAI/${name}`, stargazers_count: 2, topics: ["x"], homepage: "", language: "TS", description: `d ${name}`, pushed_at: "2026-11-01T00:00:00Z", ...over });
const ok = (data: unknown) => new Response(JSON.stringify(data), { status: 200 });

function fakeClient(existing: string[], failOn?: "select" | "insert" | "update") {
  const calls: { op: string; table: string; args: unknown[] }[] = [];
  const result = (op: string) => (op === failOn ? { data: null, error: { message: "boom" } } : { data: op === "select" ? existing.map((name) => ({ repo_name: name })) : null, error: null });
  const from = (table: string) => {
    let op = "select";
    const builder: Record<string, unknown> = {};
    const chain = (name: string) => (...args: unknown[]) => {
      if (name === "insert" || name === "update") op = name;
      calls.push({ op: name, table, args });
      return builder;
    };
    for (const name of ["select", "insert", "update", "eq", "in"]) builder[name] = chain(name);
    builder.then = (resolve: (value: unknown) => unknown) => resolve(result(op));
    return builder;
  };
  return { client: { from } as unknown as PrivilegedClient, calls };
}

describe("fetchOrgRepoMeta", () => {
  it("reads the public repos with their metadata", async () => {
    const fetchImpl = vi.fn(async () => ok([github("a", { homepage: "https://a.dev" }), github("b", { fork: true })]));
    const result = await fetchOrgRepoMeta("MuaraAI", { fetchImpl: fetchImpl as unknown as typeof fetch, token: "t" });
    expect(result.ok).toBe(true);
    expect(result.repos.map((repo) => repo.name)).toEqual(["a"]);
    expect(result.repos[0]).toMatchObject({ homepage: "https://a.dev", topics: ["x"], stars: 2 });
  });

  it("reports a failure instead of an empty list", async () => {
    expect((await fetchOrgRepoMeta("MuaraAI", { fetchImpl: (async () => new Response("{}", { status: 403 })) as unknown as typeof fetch })).ok).toBe(false);
    expect((await fetchOrgRepoMeta("bad org", {})).ok).toBe(false);
  });

  it("does not claim a complete list when there are more pages than it reads", async () => {
    const full = Array.from({ length: 100 }, (_, index) => github(`r${index}`));
    const fetchImpl = vi.fn(async () => ok(full));
    expect((await fetchOrgRepoMeta("MuaraAI", { fetchImpl: fetchImpl as unknown as typeof fetch })).ok).toBe(false);
    expect(fetchImpl).toHaveBeenCalledTimes(3);
  });
});

describe("syncShowcaseRepos", () => {
  const deps = (repos: unknown[]) => ({ token: "t", fetchImpl: (async () => ok(repos)) as unknown as typeof fetch });

  it("adds new repos as pending (the org profile as hidden) and refreshes known ones without touching status or edits", async () => {
    const { client, calls } = fakeClient(["old"]);
    const result = await syncShowcaseRepos(client, "MuaraAI", deps([github("old"), github("fresh"), github(".github")]));
    expect(result).toEqual({ ok: true, inserted: 2, updated: 1, missing: 0 });

    const inserted = calls.find((call) => call.op === "insert")!.args[0] as { repo_name: string; status: string }[];
    expect(inserted.map((row) => [row.repo_name, row.status])).toEqual([["fresh", "pending"], [".github", "hidden"]]);

    const patch = calls.find((call) => call.op === "update")!.args[0] as Record<string, unknown>;
    expect(Object.keys(patch).sort()).toEqual(["gh_description", "gh_homepage", "gh_language", "gh_missing", "gh_pushed_at", "gh_stars", "gh_synced_at", "gh_topics", "repo_url"]);
    for (const protectedField of ["status", "title", "description", "link_url", "featured", "sort_order"]) expect(patch).not.toHaveProperty(protectedField);
  });

  it("flags repos GitHub no longer returns instead of deleting them", async () => {
    const { client, calls } = fakeClient(["gone", "kept"]);
    const result = await syncShowcaseRepos(client, "MuaraAI", deps([github("kept")]));
    expect(result).toMatchObject({ ok: true, missing: 1 });
    expect(calls.some((call) => call.op === "update" && JSON.stringify(call.args[0]) === JSON.stringify({ gh_missing: true }))).toBe(true);
    expect(calls.some((call) => call.op === "in" && JSON.stringify(call.args) === JSON.stringify(["repo_name", ["gone"]]))).toBe(true);
  });

  it("changes nothing when GitHub cannot be read or the database fails", async () => {
    const down = fakeClient([]);
    expect(await syncShowcaseRepos(down.client, "MuaraAI", { fetchImpl: (async () => new Response("{}", { status: 500 })) as unknown as typeof fetch })).toMatchObject({ ok: false });
    expect(down.calls).toEqual([]);
    expect(await syncShowcaseRepos(fakeClient([], "select").client, "MuaraAI", deps([github("a")]))).toMatchObject({ ok: false });
    expect(await syncShowcaseRepos(fakeClient([], "insert").client, "MuaraAI", deps([github("a")]))).toMatchObject({ ok: false });
  });
});
