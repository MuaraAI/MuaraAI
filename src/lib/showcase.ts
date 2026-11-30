/**
 * The curated showcase (pure functions): which GitHub metadata to keep, what a published item looks like on the public
 * pages, and how an admin's edit is validated. src/lib/showcase-sync.ts talks to GitHub and the database.
 */
export type ShowcaseKind = "project" | "karya";
export type ShowcaseStatus = "pending" | "published" | "hidden";
export const SHOWCASE_STATUSES: readonly ShowcaseStatus[] = ["pending", "published", "hidden"];

export interface RepoMeta {
  name: string;
  description: string;
  topics: string[];
  homepage: string | null;
  language: string;
  stars: number;
  pushedAt: string | null;
  url: string;
}

export interface ShowcaseRow {
  id: string;
  kind: ShowcaseKind;
  source: "github_repo" | "manual";
  status: ShowcaseStatus;
  repo_name: string | null;
  repo_url: string | null;
  gh_description: string | null;
  gh_topics: string[] | null;
  gh_homepage: string | null;
  gh_language: string | null;
  gh_stars: number | null;
  gh_pushed_at: string | null;
  gh_missing: boolean;
  gh_synced_at: string | null;
  title: string | null;
  description: string | null;
  link_url: string | null;
  image_url: string | null;
  creator_name: string | null;
  featured: boolean;
  sort_order: number;
}

export const SHOWCASE_COLUMNS =
  "id, kind, source, status, repo_name, repo_url, gh_description, gh_topics, gh_homepage, gh_language, gh_stars, gh_pushed_at, gh_missing, gh_synced_at, title, description, link_url, image_url, creator_name, featured, sort_order";

const MAX_URL_LENGTH = 500;
const MAX_TOPICS = 12;

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

/** Only absolute https URLs are ever linked or shown; anything else (javascript:, http:, relative) is dropped. */
export function safeHttpsUrl(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > MAX_URL_LENGTH) return null;
  try {
    const url = new URL(trimmed);
    return url.protocol === "https:" && url.hostname ? trimmed : null;
  } catch {
    return null;
  }
}

/** Public, non-fork, non-archived repos with the metadata the showcase keeps. Anything malformed is dropped. */
export function parseRepoMeta(data: unknown): RepoMeta[] {
  if (!Array.isArray(data)) return [];
  const repos: RepoMeta[] = [];
  for (const item of data) {
    if (!isRecord(item) || typeof item.name !== "string" || typeof item.html_url !== "string") continue;
    if (item.fork === true || item.archived === true || item.private === true) continue;
    if (!item.html_url.startsWith("https://github.com/")) continue;
    repos.push({
      name: item.name,
      description: typeof item.description === "string" ? item.description : "",
      topics: Array.isArray(item.topics) ? item.topics.filter((topic): topic is string => typeof topic === "string").slice(0, MAX_TOPICS) : [],
      homepage: safeHttpsUrl(item.homepage),
      language: typeof item.language === "string" ? item.language : "",
      stars: typeof item.stargazers_count === "number" && item.stargazers_count >= 0 ? Math.floor(item.stargazers_count) : 0,
      pushedAt: typeof item.pushed_at === "string" ? item.pushed_at : null,
      url: item.html_url,
    });
  }
  return repos;
}

/** What a sync run does with the repos GitHub returned. Status and admin overrides are never part of it. */
export function planRepoSync(existing: string[], repos: RepoMeta[]): { insert: RepoMeta[]; update: RepoMeta[]; missing: string[] } {
  const known = new Set(existing);
  const present = new Set(repos.map((repo) => repo.name));
  return {
    insert: repos.filter((repo) => !known.has(repo.name)),
    update: repos.filter((repo) => known.has(repo.name)),
    missing: existing.filter((name) => !present.has(name)),
  };
}

export interface ShowcaseView {
  id: string;
  title: string;
  description: string;
  url: string;
  homepage: string | null;
  topics: string[];
  language: string;
  stars: number;
  pushedAt: string | null;
  imageUrl: string | null;
  creator: string | null;
  featured: boolean;
}

/** The public face of an item: the admin's text wins over GitHub's, and `liveStars` over the stored count. null = nothing safe to link to. */
export function toView(row: ShowcaseRow, liveStars?: number): ShowcaseView | null {
  const isRepo = row.kind === "project";
  const url = safeHttpsUrl(isRepo ? row.repo_url : row.link_url);
  if (!url) return null;
  return {
    id: row.id,
    title: row.title?.trim() || row.repo_name || "",
    description: row.description?.trim() || row.gh_description?.trim() || "",
    url,
    homepage: isRepo ? safeHttpsUrl(row.link_url) ?? safeHttpsUrl(row.gh_homepage) : null,
    topics: row.gh_topics ?? [],
    language: row.gh_language ?? "",
    stars: liveStars ?? row.gh_stars ?? 0,
    pushedAt: row.gh_pushed_at,
    imageUrl: safeHttpsUrl(row.image_url),
    creator: row.creator_name?.trim() || null,
    featured: row.featured,
  };
}

export interface ShowcaseInput {
  title: string | null;
  description: string | null;
  link_url: string | null;
  image_url: string | null;
  creator_name: string | null;
  featured: boolean;
  sort_order: number;
}

type Validated = { ok: true; value: ShowcaseInput } | { ok: false; error: string };

const LIMITS = { title: 120, description: 600, creator: 80 } as const;

/** An admin's edit. Repos keep GitHub's link and have no image or creator; a karya needs a title and a link. */
export function validateShowcaseInput(input: unknown, kind: ShowcaseKind): Validated {
  if (!isRecord(input)) return { ok: false, error: "Data tidak valid." };
  const text = (raw: unknown, max: number): string | null | undefined => {
    if (raw === undefined || raw === null) return null;
    if (typeof raw !== "string") return undefined;
    const trimmed = raw.trim();
    if (trimmed.length > max) return undefined;
    return trimmed === "" ? null : trimmed;
  };
  const url = (raw: unknown): string | null | undefined => {
    const value = text(raw, MAX_URL_LENGTH);
    if (value === undefined) return undefined;
    return value === null ? null : safeHttpsUrl(value) ?? undefined;
  };

  const title = text(input.title, LIMITS.title);
  const description = text(input.description, LIMITS.description);
  const link = url(input.link_url);
  const image = url(input.image_url);
  const creator = text(input.creator_name, LIMITS.creator);
  if ([title, description, link, image, creator].some((value) => value === undefined)) {
    return { ok: false, error: "Isi tidak valid: teks terlalu panjang, atau URL tidak diawali https://." };
  }
  if (kind === "karya" && (!title || !link)) return { ok: false, error: "Karya wajib punya judul dan tautan https://." };

  const featured = input.featured === undefined ? false : input.featured;
  const sortOrder = input.sort_order === undefined ? 0 : input.sort_order;
  if (typeof featured !== "boolean" || typeof sortOrder !== "number" || !Number.isInteger(sortOrder) || Math.abs(sortOrder) > 1000) {
    return { ok: false, error: "Urutan harus bilangan bulat antara -1000 dan 1000." };
  }

  return {
    ok: true,
    value: {
      title: title ?? null,
      description: description ?? null,
      link_url: link ?? null,
      image_url: kind === "karya" ? image ?? null : null,
      creator_name: kind === "karya" ? creator ?? null : null,
      featured,
      sort_order: sortOrder,
    },
  };
}
