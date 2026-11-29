import { describe, expect, it } from "vitest";
import { SEVERITIES, validateReport } from "../src/lib/security-reports";

const valid = {
  title: "Service key exposed in a public bundle",
  repo: "ai-web",
  severity: "critical",
  description: "The service role key can be read from the client bundle, so anyone can bypass row level security.",
  steps: "Open the site, view the JS bundle, search for the key.",
};

describe("validateReport", () => {
  it("accepts a complete report and trims it", () => {
    const result = validateReport({ ...valid, title: `  ${valid.title}  `, steps: "" });
    expect(result).toEqual({ ok: true, value: { ...valid, steps: null } });
  });

  it("knows four severities", () => {
    expect([...SEVERITIES]).toEqual(["critical", "high", "medium", "low"]);
  });

  it("rejects what is missing, too short, too long or not a known severity", () => {
    const bad = (over: Record<string, unknown>) => validateReport({ ...valid, ...over });
    expect(bad({ title: "abc" }).ok).toBe(false);
    expect(bad({ title: "x".repeat(121) }).ok).toBe(false);
    expect(bad({ repo: "" }).ok).toBe(false);
    expect(bad({ repo: "not a repo!" }).ok).toBe(false);
    expect(bad({ severity: "urgent" }).ok).toBe(false);
    expect(bad({ description: "too short" }).ok).toBe(false);
    expect(bad({ description: "x".repeat(5001) }).ok).toBe(false);
    expect(bad({ steps: "x".repeat(3001) }).ok).toBe(false);
    expect(validateReport(null).ok).toBe(false);
    expect(validateReport("nope").ok).toBe(false);
  });
});
