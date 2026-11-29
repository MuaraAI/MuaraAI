import type { Locale } from "@/lib/locale";
import { DATE_LOCALE } from "@/lib/portal-copy";

export type Division = "builder" | "creative" | "cybersecurity";
export const DIVISION_LABEL_PREFIX = "div:";
export type Enforcement = "dry_run" | "warn_only" | "full";
export type Standing = "good" | "warned";

export interface ContributionRules {
  enforcement: Enforcement;
  org: string;
  newWorkLabel: string;
  builder: { mergedPrs: number; commits: number; newRepos: number };
  creative: { newWorks: number };
  cybersecurity: { mergedPrs: number; reports: number };
  /** Tasks a member owes per month in each extra division they chose to take on (a miss only warns). */
  secondaryTasks: number;
  /** Multipliers of the base target needed for tiers Arus, Pasang and Samudra. */
  tierMultipliers: { arus: number; pasang: number; samudra: number };
}

export interface PullRequestFact {
  repo: string;
  author: string;
  mergedAt: string;
  commits: number;
  labels: string[];
}

export interface MonthlyStats {
  mergedPrs: number;
  commits: number;
  newRepos: number;
  newWorks: number;
  /** Accepted security reports (Cybersecurity). Absent = none. */
  reports?: number;
  /** PRs labelled `div:<division>` this month, per division. */
  secondary?: Partial<Record<Division, number>>;
}

export const DEFAULT_RULES: ContributionRules = {
  enforcement: "dry_run",
  org: "MuaraAI",
  newWorkLabel: "karya-baru",
  builder: { mergedPrs: 10, commits: 50, newRepos: 1 },
  creative: { newWorks: 2 },
  cybersecurity: { mergedPrs: 5, reports: 1 },
  secondaryTasks: 2,
  tierMultipliers: { arus: 1.5, pasang: 2, samudra: 3 },
};

/** Strictly increasing, above 1 and at most 10. */
export const isValidTierMultipliers = (m: ContributionRules["tierMultipliers"] | undefined): boolean =>
  !!m &&
  [m.arus, m.pasang, m.samudra].every((value) => typeof value === "number" && Number.isFinite(value)) &&
  m.arus > 1 &&
  m.arus < m.pasang &&
  m.pasang < m.samudra &&
  m.samudra <= 10;

const ENFORCEMENTS: readonly Enforcement[] = ["dry_run", "warn_only", "full"];

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const count = (value: unknown, fallback: number): number =>
  typeof value === "number" && Number.isFinite(value) && value >= 0 ? Math.floor(value) : fallback;
const text = (value: unknown, fallback: string): string =>
  typeof value === "string" && value.trim() ? value.trim() : fallback;

/** Reads the snake_case `contribution_rules` setting; every invalid field falls back to its default. */
export function parseRules(value: unknown): ContributionRules {
  const root = isRecord(value) ? value : {};
  const builder = isRecord(root.builder) ? root.builder : {};
  const creative = isRecord(root.creative) ? root.creative : {};
  const cyber = isRecord(root.cybersecurity) ? root.cybersecurity : {};
  const d = DEFAULT_RULES;
  const rawTiers = isRecord(root.tier_multipliers) ? root.tier_multipliers : {};
  const parsedTiers = { arus: rawTiers.arus, pasang: rawTiers.pasang, samudra: rawTiers.samudra } as ContributionRules["tierMultipliers"];

  return {
    tierMultipliers: isValidTierMultipliers(parsedTiers) ? parsedTiers : d.tierMultipliers,
    enforcement: ENFORCEMENTS.includes(root.enforcement as Enforcement) ? (root.enforcement as Enforcement) : "dry_run",
    org: text(root.org, d.org),
    newWorkLabel: text(root.new_work_label, d.newWorkLabel),
    builder: {
      mergedPrs: count(builder.merged_prs, d.builder.mergedPrs),
      commits: count(builder.commits, d.builder.commits),
      newRepos: count(builder.new_repos, d.builder.newRepos),
    },
    creative: { newWorks: count(creative.new_works, d.creative.newWorks) },
    cybersecurity: {
      mergedPrs: count(cyber.merged_prs, d.cybersecurity.mergedPrs),
      reports: count(cyber.reports, d.cybersecurity.reports),
    },
    secondaryTasks: count(root.secondary_tasks, d.secondaryTasks),
  };
}

/** The shape stored in `community_settings` (snake_case). */
export function serializeRules(rules: ContributionRules): Record<string, unknown> {
  return {
    enforcement: rules.enforcement,
    org: rules.org,
    new_work_label: rules.newWorkLabel,
    builder: {
      merged_prs: rules.builder.mergedPrs,
      commits: rules.builder.commits,
      new_repos: rules.builder.newRepos,
    },
    creative: { new_works: rules.creative.newWorks },
    cybersecurity: { merged_prs: rules.cybersecurity.mergedPrs, reports: rules.cybersecurity.reports },
    secondary_tasks: rules.secondaryTasks,
    tier_multipliers: { ...rules.tierMultipliers },
  };
}

const pad = (value: number) => String(value).padStart(2, "0");

const WIB_OFFSET_MS = 7 * 3_600_000;

/** First day of the month of `date` in WIB (UTC+7), as YYYY-MM-01. */
export function monthStart(date: Date): string {
  const wib = new Date(date.getTime() + WIB_OFFSET_MS);
  return `${wib.getUTCFullYear()}-${pad(wib.getUTCMonth() + 1)}-01`;
}

/** The instants a WIB month spans: `from` inclusive, `until` exclusive, as UTC ISO strings. */
export function monthRange(month: string): { from: string; until: string } {
  const at = (m: string) => new Date(Date.parse(`${m}T00:00:00Z`) - WIB_OFFSET_MS).toISOString().replace(".000Z", "Z");
  return { from: at(month), until: at(nextMonth(month)) };
}

function shiftMonth(month: string, delta: number): string {
  const [year, monthNumber] = month.split("-").map(Number);
  return monthStart(new Date(Date.UTC(year, monthNumber - 1 + delta, 1)));
}

export const previousMonth = (month: string): string => shiftMonth(month, -1);
export const nextMonth = (month: string): string => shiftMonth(month, 1);

/** "2026-11-01" -> "November 2026" (Indonesian). */
export function monthLabel(month: string, locale: Locale = "id"): string {
  return new Date(`${month}T00:00:00Z`).toLocaleDateString(DATE_LOCALE[locale], { month: "long", year: "numeric", timeZone: "UTC" });
}

/** A member is not evaluated for the month they were approved in, nor before it. */
export function isGraceMonth(month: string, membershipStartedAt: string | null): boolean {
  if (!membershipStartedAt) return true;
  const started = new Date(membershipStartedAt);
  if (Number.isNaN(started.getTime())) return true;
  return month <= monthStart(started);
}

export function summarizeMonth(input: {
  login: string;
  prs: PullRequestFact[];
  ownedReposCreatedInMonth: number;
  newWorkLabel: string;
  secondaryDivisions?: Division[];
  reports?: number;
}): MonthlyStats {
  const label = input.newWorkLabel.toLowerCase();
  const hasLabel = (pr: PullRequestFact, wanted: string) => pr.labels.some((name) => name.toLowerCase() === wanted);
  const secondary: Partial<Record<Division, number>> = {};
  for (const division of input.secondaryDivisions ?? []) {
    secondary[division] = input.prs.filter((pr) => hasLabel(pr, `${DIVISION_LABEL_PREFIX}${division}`)).length;
  }

  return {
    mergedPrs: input.prs.length,
    commits: input.prs.reduce((total, pr) => total + pr.commits, 0),
    newRepos: input.ownedReposCreatedInMonth,
    newWorks: input.prs.filter((pr) => hasLabel(pr, label)).length,
    reports: input.reports ?? 0,
    secondary,
  };
}

export function meetsTarget(division: Division, stats: MonthlyStats, rules: ContributionRules): boolean {
  if (division === "builder") {
    const target = rules.builder;
    return stats.mergedPrs >= target.mergedPrs && stats.commits >= target.commits && stats.newRepos >= target.newRepos;
  }
  if (division === "cybersecurity") {
    const target = rules.cybersecurity;
    return stats.mergedPrs >= target.mergedPrs && (stats.reports ?? 0) >= target.reports;
  }
  return stats.newWorks >= rules.creative.newWorks;
}

/** Extra divisions where the member did fewer tasks than promised. Only ever a warning. */
export function secondaryShortfalls(stats: MonthlyStats, secondaryDivisions: Division[], rules: ContributionRules): Division[] {
  return secondaryDivisions.filter((division) => (stats.secondary?.[division] ?? 0) < rules.secondaryTasks);
}

export function nextStanding(
  previous: Standing,
  met: boolean
): { standing: Standing; action: "none" | "warn" | "kick" | "recover" } {
  if (previous === "good") return met ? { standing: "good", action: "none" } : { standing: "warned", action: "warn" };
  return met ? { standing: "good", action: "recover" } : { standing: "warned", action: "kick" };
}

const isContributionDivision = (value: unknown): value is Division => value === "builder" || value === "creative" || value === "cybersecurity";

/** The main division (it sets the target) and the extra ones the member took on. Unknown values fall back to builder. */
export function contributionDivisions(row: { division?: string | null; divisions?: string[] | null }): { primary: Division; secondary: Division[] } {
  const primary: Division = isContributionDivision(row.division) ? row.division : "builder";
  const secondary = [...new Set((row.divisions ?? []).filter(isContributionDivision))].filter((division) => division !== primary);
  return { primary, secondary };
}

/** A `monthly_contributions` row as stats. */
export function statsFromRow(row: { merged_prs: number; commits: number; new_repos: number; new_works: number; reports?: number | null; secondary?: unknown }): MonthlyStats {
  const secondary: Partial<Record<Division, number>> = {};
  if (isRecord(row.secondary)) {
    for (const [key, value] of Object.entries(row.secondary)) if (isContributionDivision(key) && typeof value === "number") secondary[key] = value;
  }
  return { mergedPrs: row.merged_prs, commits: row.commits, newRepos: row.new_repos, newWorks: row.new_works, reports: row.reports ?? 0, secondary };
}
