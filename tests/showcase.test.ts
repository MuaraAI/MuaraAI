import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { parseRepoMeta, planRepoSync, safeHttpsUrl, toView, validateShowcaseInput, type RepoMeta, type ShowcaseRow } from "../src/lib/showcase";

const row = (over: Partial<ShowcaseRow> = {}): ShowcaseRow => ({
  id: "1", kind: "project", source: "github_repo", status: "published", repo_name: "chess-agent", repo_url: "https://github.com/MuaraAI/chess-agent",
  gh_description: "A chess bot", gh_topics: ["chess", "ai"], gh_homepage: "https://chess.example.com", gh_language: "Python", gh_stars: 3, gh_pushed_at: "2026-11-20T10:00:00Z",
  gh_missing: false, gh_synced_at: null, title: null, description: null, link_url: null, image_url: null, creator_name: null, featured: false, sort_order: 0, ...over,
});

describe("safeHttpsUrl", () => {
  it("keeps absolute https URLs and drops everything else", () => {
    expect(safeHttpsUrl(" https://muaraai.com/x ")).toBe("https://muaraai.com/x");
    for (const bad of ["http://muaraai.com", "javascript:alert(1)", "//muaraai.com", "/karya", "https://", "", null, 5, `https://a.com/${"x".repeat(600)}`]) expect(safeHttpsUrl(bad)).toBeNull();
  });
});

describe("parseRepoMeta", () => {
  const github = (over: Record<string, unknown> = {}) => ({ name: "r", html_url: "https://github.com/MuaraAI/r", stargazers_count: 4, pushed_at: "2026-11-01T00:00:00Z", topics: ["a"], homepage: "https://r.dev", language: "Go", description: "d", ...over });

  it("keeps the metadata the showcase needs", () => {
    expect(parseRepoMeta([github()])).toEqual([{ name: "r", description: "d", topics: ["a"], homepage: "https://r.dev", language: "Go", stars: 4, pushedAt: "2026-11-01T00:00:00Z", url: "https://github.com/MuaraAI/r" }]);
  });

  it("drops forks, archived and private repos, foreign URLs and malformed items, and unsafe homepages", () => {
    const result = parseRepoMeta([github({ fork: true }), github({ archived: true }), github({ private: true }), github({ html_url: "https://evil.com/x" }), null, "x", { name: 1 }, github({ name: "ok", homepage: "javascript:alert(1)" })]);
    expect(result.map((repo) => repo.name)).toEqual(["ok"]);
    expect(result[0].homepage).toBeNull();
  });
});

describe("planRepoSync", () => {
  const repo = (name: string) => ({ name }) as RepoMeta;
  it("inserts new repos, updates known ones and flags the ones GitHub no longer returns", () => {
    expect(planRepoSync(["a", "b"], [repo("b"), repo("c")])).toEqual({ insert: [repo("c")], update: [repo("b")], missing: ["a"] });
  });
});

describe("toView", () => {
  it("prefers the admin's text over GitHub's and live stars over the stored count", () => {
    const view = toView(row({ title: "Chess Agent", description: "Bot catur", link_url: "https://catur.example.com" }), 9);
    expect(view).toMatchObject({ title: "Chess Agent", description: "Bot catur", homepage: "https://catur.example.com", stars: 9, topics: ["chess", "ai"] });
  });

  it("falls back to GitHub's name, description, homepage and stored stars", () => {
    expect(toView(row())).toMatchObject({ title: "chess-agent", description: "A chess bot", homepage: "https://chess.example.com", stars: 3 });
  });

  it("links a karya to its own URL and shows its creator and image", () => {
    const view = toView(row({ kind: "karya", source: "manual", repo_name: null, repo_url: null, title: "Poster", link_url: "https://behance.net/p", image_url: "https://img.example.com/p.png", creator_name: "Sari" }));
    expect(view).toMatchObject({ title: "Poster", url: "https://behance.net/p", imageUrl: "https://img.example.com/p.png", creator: "Sari", homepage: null });
  });

  it("returns nothing for an item without a safe link", () => {
    expect(toView(row({ repo_url: "http://github.com/x" }))).toBeNull();
    expect(toView(row({ kind: "karya", link_url: null }))).toBeNull();
  });
});

describe("validateShowcaseInput", () => {
  it("accepts a karya with a title and an https link, and trims it", () => {
    const result = validateShowcaseInput({ title: " Poster ", description: "", link_url: "https://behance.net/p", image_url: "https://i.example.com/p.png", creator_name: "Sari", sort_order: 2 }, "karya");
    expect(result).toEqual({ ok: true, value: { title: "Poster", description: null, link_url: "https://behance.net/p", image_url: "https://i.example.com/p.png", creator_name: "Sari", featured: false, sort_order: 2 } });
  });

  it("requires a title and a link for a karya", () => {
    expect(validateShowcaseInput({ title: "", link_url: "https://a.com" }, "karya").ok).toBe(false);
    expect(validateShowcaseInput({ title: "x", link_url: "" }, "karya").ok).toBe(false);
  });

  it("rejects non-https links, long text and bad ordering", () => {
    for (const bad of [{ title: "x", link_url: "http://a.com" }, { title: "x", link_url: "javascript:1" }, { title: "x".repeat(121), link_url: "https://a.com" }, { title: "x", link_url: "https://a.com", sort_order: 1.5 }, { title: "x", link_url: "https://a.com", sort_order: 5000 }, { title: "x", link_url: "https://a.com", featured: "yes" }, null]) {
      expect(validateShowcaseInput(bad, "karya").ok).toBe(false);
    }
  });

  it("lets a repo have only overrides: image and creator are ignored", () => {
    const result = validateShowcaseInput({ title: "Nama bagus", image_url: "https://i.example.com/p.png", creator_name: "Sari", featured: true }, "project");
    expect(result).toEqual({ ok: true, value: { title: "Nama bagus", description: null, link_url: null, image_url: null, creator_name: null, featured: true, sort_order: 0 } });
  });
});

describe("showcase migration", () => {
  const sql = fs.readFileSync(path.resolve(__dirname, "../supabase/migrations/20261209_showcase_items.sql"), "utf8");
  it("is private to the server and only holds https links", () => {
    expect(sql).toContain("ENABLE ROW LEVEL SECURITY");
    expect(sql).toContain("REVOKE ALL ON public.showcase_items FROM anon, authenticated");
    expect(sql).toContain("showcase_https_urls");
    expect(sql).toContain("CHECK (status IN ('pending', 'published', 'hidden'))");
    expect(sql).toContain("status text NOT NULL DEFAULT 'pending'");
  });
});
