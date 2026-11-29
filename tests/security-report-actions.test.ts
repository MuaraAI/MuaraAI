import { beforeEach, describe, expect, it, vi } from "vitest";

let user: { id: string } | null = { id: "u1" };
let caller: { hierarchy: string; roles: string[] } | null = { hierarchy: "member", roles: [] };
let memberRow: Record<string, unknown> | null = { registration_status: "approved", membership_status: "active" };
let recent = 0;
let insertError: unknown = null;
const inserted: Record<string, unknown>[] = [];
const updated: { payload: Record<string, unknown>; id: string }[] = [];
const notify = vi.hoisted(() => vi.fn(async () => ({})));

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user } }) },
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: caller }) }) }) }),
  }),
}));
vi.mock("@/lib/supabase/admin", () => ({
  createPrivilegedClient: async () => ({
    from: (table: string) => {
      if (table === "members") return { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: memberRow }) }) }) };
      return {
        select: () => ({ eq: () => ({ gte: async () => ({ count: recent, error: null }) }) }),
        insert: async (row: Record<string, unknown>) => {
          inserted.push(row);
          return { error: insertError };
        },
        update: (payload: Record<string, unknown>) => ({
          eq: async (_column: string, id: string) => {
            updated.push({ payload, id });
            return { error: null };
          },
        }),
      };
    },
  }),
}));
vi.mock("@/lib/notify", () => ({ notifyMaintainers: notify }));

import { reviewSecurityReport, submitSecurityReport } from "../src/app/actions/security-reports";

const report = { title: "Key exposed in bundle", repo: "ai-web", severity: "critical", description: "The key can be read from the public client bundle by anyone.", steps: "" };
const REPORT_ID = "11111111-1111-4111-8111-111111111111";

beforeEach(() => {
  user = { id: "u1" };
  caller = { hierarchy: "member", roles: [] };
  memberRow = { registration_status: "approved", membership_status: "active" };
  recent = 0;
  insertError = null;
  inserted.length = 0;
  updated.length = 0;
  notify.mockClear();
});

describe("submitSecurityReport", () => {
  it("stores the report for the signed-in member and alerts maintainers without any detail", async () => {
    expect(await submitSecurityReport(report)).toEqual({ success: true });
    expect(inserted[0]).toMatchObject({ reporter_id: "u1", repo: "ai-web", severity: "critical", steps: null });
    const [, text] = notify.mock.calls[0] as unknown as [string, string];
    expect(text).not.toMatch(/ai-web|critical|key/i);
  });

  it("rejects bad input, signed-out callers, inactive members and the daily limit", async () => {
    expect((await submitSecurityReport({ ...report, severity: "x" })).success).toBe(false);
    user = null;
    expect((await submitSecurityReport(report)).success).toBe(false);
    user = { id: "u1" };
    memberRow = { registration_status: "pending", membership_status: "active" };
    expect((await submitSecurityReport(report)).success).toBe(false);
    memberRow = { registration_status: "approved", membership_status: "active" };
    recent = 10;
    expect((await submitSecurityReport(report)).error).toMatch(/Batas/);
    expect(inserted).toEqual([]);
  });

  it("never leaks a database error to the caller", async () => {
    insertError = { message: "duplicate key value violates ..." };
    const result = await submitSecurityReport(report);
    expect(result.success).toBe(false);
    expect(result.error).not.toMatch(/duplicate/);
  });
});

describe("reviewSecurityReport", () => {
  it("lets only a maintainer accept or reject", async () => {
    expect((await reviewSecurityReport(REPORT_ID, "accepted")).success).toBe(false);
    expect(updated).toEqual([]);

    caller = { hierarchy: "maintainer", roles: [] };
    expect(await reviewSecurityReport(REPORT_ID, "accepted")).toEqual({ success: true });
    expect(updated[0]).toMatchObject({ id: REPORT_ID, payload: { status: "accepted", reviewed_by: "u1" } });
  });

  it("rejects malformed ids and decisions", async () => {
    caller = { hierarchy: "maintainer", roles: [] };
    expect((await reviewSecurityReport("not-an-id", "accepted")).success).toBe(false);
    expect((await reviewSecurityReport(REPORT_ID, "submitted" as never)).success).toBe(false);
    expect(updated).toEqual([]);
  });
});
