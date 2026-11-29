import { describe, expect, it } from "vitest";
import {
  DEFAULT_RULES,
  isGraceMonth,
  isValidTierMultipliers,
  meetsTarget,
  secondaryShortfalls,
  contributionDivisions,
  monthRange,
  monthStart,
  nextMonth,
  nextStanding,
  parseRules,
  previousMonth,
  serializeRules,
  summarizeMonth,
  type MonthlyStats,
  type PullRequestFact,
} from "../src/lib/contributions/rules";

const pr = (over: Partial<PullRequestFact> = {}): PullRequestFact => ({
  repo: "site",
  author: "budi",
  mergedAt: "2026-11-10T00:00:00Z",
  commits: 3,
  labels: [],
  ...over,
});

const stats = (over: Partial<MonthlyStats> = {}): MonthlyStats => ({
  mergedPrs: 0,
 
  commits: 0,
  newRepos: 0,
  newWorks: 0,
  ...over,
});

describe("parseRules / serializeRules", () => {
  it("falls back to the defaults for missing or invalid input", () => {
    expect(parseRules(null)).toEqual(DEFAULT_RULES);
    expect(parseRules("nope")).toEqual(DEFAULT_RULES);
    expect(DEFAULT_RULES.enforcement).toBe("dry_run");
    expect(DEFAULT_RULES.builder).toEqual({ mergedPrs: 10, commits: 50, newRepos: 1 });
    expect(DEFAULT_RULES.creative).toEqual({ newWorks: 2 });
    expect(DEFAULT_RULES.cybersecurity).toEqual({ mergedPrs: 5, reports: 1 });
    expect(DEFAULT_RULES.secondaryTasks).toBe(2);
  });

  it("reads the snake_case setting and repairs bad fields one by one", () => {
    const parsed = parseRules({
      enforcement: "yolo",
      org: "Other",
      new_work_label: "karya",
      builder: { merged_prs: -3, commits: "many", },
      creative: { new_works: 3 },
      cybersecurity: { reports: "x", merged_prs: 7 },
      secondary_tasks: 4,
    });
    expect(parsed.enforcement).toBe("dry_run");
    expect(parsed.org).toBe("Other");
    expect(parsed.newWorkLabel).toBe("karya");
    expect(parsed.builder).toEqual({ mergedPrs: 10, commits: 50, newRepos: 1 });
    expect(parsed.creative).toEqual({ newWorks: 3 });
    expect(parsed.cybersecurity).toEqual({ mergedPrs: 7, reports: 1 });
    expect(parsed.secondaryTasks).toBe(4);
    expect(parseRules({ enforcement: "full" }).enforcement).toBe("full");
    expect(parseRules({ enforcement: "warn_only" }).enforcement).toBe("warn_only");
  });

  it("round-trips through serializeRules", () => {
    const rules = { ...DEFAULT_RULES, enforcement: "warn_only" as const, builder: { ...DEFAULT_RULES.builder, mergedPrs: 8 } };
    expect(parseRules(serializeRules(rules))).toEqual(rules);
    expect(serializeRules(rules)).toMatchObject({ new_work_label: "karya-baru", builder: { merged_prs: 8 } });
  });
});

describe("tier multipliers", () => {
  it("reads tier_multipliers from the setting and writes them back", () => {
    const rules = parseRules({ tier_multipliers: { arus: 2, pasang: 3, samudra: 5 } });
    expect(rules.tierMultipliers).toEqual({ arus: 2, pasang: 3, samudra: 5 });
    expect(serializeRules(rules)).toMatchObject({ tier_multipliers: { arus: 2, pasang: 3, samudra: 5 } });
  });

  it("falls back to 1.5 / 2 / 3 when missing, not numbers, or not strictly increasing", () => {
    for (const bad of [undefined, { arus: "x", pasang: 2, samudra: 3 }, { arus: 3, pasang: 2, samudra: 4 }, { arus: 1, pasang: 2, samudra: 3 }, { arus: 2, pasang: 3, samudra: 11 }]) {
      expect(parseRules({ tier_multipliers: bad }).tierMultipliers).toEqual({ arus: 1.5, pasang: 2, samudra: 3 });
    }
  });

  it("validates strictly increasing multipliers above 1 and up to 10", () => {
    expect(isValidTierMultipliers({ arus: 1.5, pasang: 2, samudra: 3 })).toBe(true);
    expect(isValidTierMultipliers({ arus: 1.5, pasang: 1.5, samudra: 3 })).toBe(false);
    expect(isValidTierMultipliers({ arus: 1.5, pasang: 2, samudra: 10.5 })).toBe(false);
    expect(isValidTierMultipliers({ arus: NaN, pasang: 2, samudra: 3 })).toBe(false);
  });
});

describe("month helpers", () => {
  it("uses WIB (UTC+7) month boundaries", () => {
    expect(monthStart(new Date("2026-11-30T16:59:59Z"))).toBe("2026-11-01");
    expect(monthStart(new Date("2026-11-30T17:00:00Z"))).toBe("2026-12-01");
    expect(monthStart(new Date("2026-12-31T17:00:00Z"))).toBe("2027-01-01");
    expect(monthRange("2026-11-01")).toEqual({ from: "2026-10-31T17:00:00Z", until: "2026-11-30T17:00:00Z" });
    expect(previousMonth("2026-01-01")).toBe("2025-12-01");
    expect(previousMonth("2026-11-01")).toBe("2026-10-01");
    expect(nextMonth("2026-12-01")).toBe("2027-01-01");
  });

  it("treats the approval month and earlier as grace, and missing start dates as grace", () => {
    expect(isGraceMonth("2026-11-01", "2026-11-15T00:00:00Z")).toBe(true);
    expect(isGraceMonth("2026-10-01", "2026-11-15T00:00:00Z")).toBe(true);
    expect(isGraceMonth("2026-12-01", "2026-11-15T00:00:00Z")).toBe(false);
    expect(isGraceMonth("2026-12-01", null)).toBe(true);
  });
});

describe("summarizeMonth", () => {
  const base = { login: "budi", ownedReposCreatedInMonth: 0, newWorkLabel: "karya-baru" };

  it("counts every merged PR, approved or not, and sums their commits", () => {
    const result = summarizeMonth({ ...base, prs: [pr(), pr(), pr({ commits: 5 })] });
    expect(result.mergedPrs).toBe(3);
    expect(result.commits).toBe(11);
  });

  it("counts new works by label (case-insensitive) and passes through new repos", () => {
    const result = summarizeMonth({
      ...base,
      ownedReposCreatedInMonth: 2,
      prs: [pr({ labels: ["Karya-Baru"] }), pr({ labels: ["karya-baru"] }), pr({ labels: ["bug"] })],
    });
    expect(result.newWorks).toBe(2);
    expect(result.newRepos).toBe(2);
  });
});

describe("meetsTarget", () => {
  const builderFull = stats({ mergedPrs: 10, commits: 50, newRepos: 1 });
  const creativeFull = stats({ newWorks: 2 });
  const cyberFull = stats({ mergedPrs: 5, reports: 1 });

  it("passes a builder exactly at the limits and fails when any metric is short", () => {
    expect(meetsTarget("builder", builderFull, DEFAULT_RULES)).toBe(true);
    for (const key of ["mergedPrs", "commits", "newRepos"] as const) {
      expect(meetsTarget("builder", { ...builderFull, [key]: builderFull[key] - 1 }, DEFAULT_RULES)).toBe(false);
    }
  });

  it("asks a creative only for new works", () => {
    expect(meetsTarget("creative", creativeFull, DEFAULT_RULES)).toBe(true);
    expect(meetsTarget("creative", { ...creativeFull, newWorks: 1 }, DEFAULT_RULES)).toBe(false);
    expect(meetsTarget("creative", stats({ mergedPrs: 0, commits: 0, newRepos: 0, newWorks: 2 }), DEFAULT_RULES)).toBe(true);
  });

  it("asks Cybersecurity for 5 PRs and one accepted report", () => {
    expect(meetsTarget("cybersecurity", cyberFull, DEFAULT_RULES)).toBe(true);
    expect(meetsTarget("cybersecurity", { ...cyberFull, mergedPrs: 4 }, DEFAULT_RULES)).toBe(false);
    expect(meetsTarget("cybersecurity", { ...cyberFull, reports: 0 }, DEFAULT_RULES)).toBe(false);
  });
});

describe("extra divisions", () => {
  it("counts PRs labelled div:<division> for each extra division", () => {
    const result = summarizeMonth({
      login: "budi",
      prs: [pr({ labels: ["div:creative"] }), pr({ labels: ["DIV:Creative"] }), pr({ labels: ["div:cybersecurity"] }), pr()],
      ownedReposCreatedInMonth: 0,
      newWorkLabel: "karya-baru",
      secondaryDivisions: ["creative", "cybersecurity"],
    });
    expect(result.secondary).toEqual({ creative: 2, cybersecurity: 1 });
  });

  it("only reports the extra divisions that fall short, and never changes whether the target is met", () => {
    const behind = stats({ mergedPrs: 10, commits: 50, newRepos: 1, secondary: { creative: 1, cybersecurity: 2 } });
    expect(secondaryShortfalls(behind, ["creative", "cybersecurity"], DEFAULT_RULES)).toEqual(["creative"]);
    expect(secondaryShortfalls(behind, [], DEFAULT_RULES)).toEqual([]);
    expect(meetsTarget("builder", behind, DEFAULT_RULES)).toBe(true);
  });

  it("reads the primary and extra divisions from a member row", () => {
    expect(contributionDivisions({ division: "creative", divisions: ["builder", "creative", "cybersecurity", "x"] })).toEqual({ primary: "creative", secondary: ["builder", "cybersecurity"] });
    expect(contributionDivisions({ division: null, divisions: null })).toEqual({ primary: "builder", secondary: [] });
  });
});

describe("nextStanding", () => {
  it("warns first, kicks on a consecutive miss, and recovers after a good month", () => {
    expect(nextStanding("good", true)).toEqual({ standing: "good", action: "none" });
    expect(nextStanding("good", false)).toEqual({ standing: "warned", action: "warn" });
    expect(nextStanding("warned", true)).toEqual({ standing: "good", action: "recover" });
    expect(nextStanding("warned", false)).toEqual({ standing: "warned", action: "kick" });
  });
});
