import type { PrivilegedClient } from "@/lib/supabase/admin";
import { hiddenRepoNames } from "@/lib/community-content";
import { parseRepoMeta, planRepoSync, type RepoMeta } from "@/lib/showcase";

const ORG_PATTERN = /^[A-Za-z0-9-]{1,39}$/;
const PAGE_SIZE = 100;
const MAX_PAGES = 3;
const TIMEOUT_MS = 10_000;
const LIVE_REVALIDATE_SECONDS = 300;

/** Never throws. `fresh` skips the cache (admin sync); otherwise results are cached for a few minutes (public stars). */
export async function fetchOrgRepoMeta(
  org: string,
  deps: { token?: string; fetchImpl?: typeof fetch; fresh?: boolean } = {}
): Promise<{ repos: RepoMeta[]; ok: boolean }> {
  if (!ORG_PATTERN.test(org)) return { repos: [], ok: false };
  const headers: Record<string, string> = { Accept: "application/vnd.github+json", "User-Agent": "MuaraAI-Portal" };
  if (deps.token) headers.Authorization = `Bearer ${deps.token}`;

  const repos: RepoMeta[] = [];
  try {
    for (let page = 1; page <= MAX_PAGES; page += 1) {
      const response = await (deps.fetchImpl ?? fetch)(`https://api.github.com/orgs/${org}/repos?type=public&per_page=${PAGE_SIZE}&page=${page}`, {
        headers,
        ...(deps.fresh ? { cache: "no-store" } : { next: { revalidate: LIVE_REVALIDATE_SECONDS } }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      } as RequestInit);
      if (!response.ok) return { repos: [], ok: false };
      const data: unknown = await response.json();
      if (!Array.isArray(data)) return { repos: [], ok: false };
      repos.push(...parseRepoMeta(data));
      if (data.length < PAGE_SIZE) return { repos, ok: true };
    }
    // More pages than we read: the list is incomplete, so say so instead of marking the rest missing.
    return { repos: [], ok: false };
  } catch {
    return { repos: [], ok: false };
  }
}

const githubFields = (repo: RepoMeta, now: string) => ({
  repo_url: repo.url,
  gh_description: repo.description || null,
  gh_topics: repo.topics,
  gh_homepage: repo.homepage,
  gh_language: repo.language || null,
  gh_stars: repo.stars,
  gh_pushed_at: repo.pushedAt,
  gh_missing: false,
  gh_synced_at: now,
});

export type SyncResult = { ok: true; inserted: number; updated: number; missing: number } | { ok: false; error: string };

const FAILED: SyncResult = { ok: false, error: "Gagal menyinkronkan repo. Coba lagi." };

/**
 * Pulls the org's public repos into showcase_items. New repos arrive as `pending` (the org profile and unreleased repos as
 * `hidden`); existing ones only get their gh_* fields refreshed, so status and the admin's edits are never touched.
 */
export async function syncShowcaseRepos(client: PrivilegedClient, org: string, deps: { token?: string; fetchImpl?: typeof fetch }): Promise<SyncResult> {
  const fetched = await fetchOrgRepoMeta(org, { ...deps, fresh: true });
  if (!fetched.ok) return { ok: false, error: "Gagal membaca repo dari GitHub. Coba lagi." };

  const { data: rows, error } = await client.from("showcase_items").select("repo_name").eq("source", "github_repo");
  if (error || !rows) return FAILED;
  const plan = planRepoSync(rows.map((row) => String(row.repo_name)), fetched.repos);
  const now = new Date().toISOString();
  const hidden = new Set(hiddenRepoNames.map((name) => name.toLowerCase()));

  if (plan.insert.length > 0) {
    const { error: insertError } = await client.from("showcase_items").insert(
      plan.insert.map((repo) => ({
        kind: "project",
        source: "github_repo",
        status: hidden.has(repo.name.toLowerCase()) ? "hidden" : "pending",
        repo_name: repo.name,
        ...githubFields(repo, now),
      }))
    );
    if (insertError) return FAILED;
  }
  for (const repo of plan.update) {
    const { error: updateError } = await client.from("showcase_items").update(githubFields(repo, now)).eq("source", "github_repo").eq("repo_name", repo.name);
    if (updateError) return FAILED;
  }
  if (plan.missing.length > 0) {
    const { error: missingError } = await client.from("showcase_items").update({ gh_missing: true }).eq("source", "github_repo").in("repo_name", plan.missing);
    if (missingError) return FAILED;
  }
  return { ok: true, inserted: plan.insert.length, updated: plan.update.length, missing: plan.missing.length };
}
