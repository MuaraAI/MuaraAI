import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetRateLimit } from "../src/lib/security/rate-limit";

const insertMock = vi.fn();
const updateMock = vi.fn();
let existingRow: Record<string, unknown> | null = null;
const notifyMock = vi.fn();
let settings: Record<string, unknown> = {};

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: {
      getUser: async () => ({
        data: { user: { id: "u1", email: "budi@example.com", user_metadata: { user_name: "budi" } } },
        error: null,
      }),
    },
    from: (table: string) => {
      if (table === "community_settings") {
        return {
          select: () => ({
            eq: (_column: string, key: string) => ({
              single: async () =>
                key in settings
                  ? { data: { value: settings[key] }, error: null }
                  : { data: null, error: { message: "not found" } },
            }),
          }),
        };
      }
      return {
        select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: existingRow }) }) }),
        insert: insertMock,
        update: (row: unknown) => ({ eq: async (column: string, value: string) => updateMock(row, column, value) }),
      };
    },
  }),
}));

vi.mock("@/lib/notify", () => ({ notifyMaintainers: (...args: unknown[]) => notifyMock(...args) }));

import { submitProofOfWork } from "../src/app/actions/pow";
import type { PoWInput } from "../src/lib/validation";

const input: PoWInput = {
  fullName: "  Budi Santoso ",
  affiliation: "umum",
  institution: " Universitas Contoh ",
  phoneWa: "081234567890",
  telegramUsername: "@budi_dev1",
  division: "builder",
  track: "Web",
  joinReason: `  ${"Saya ingin belajar dan membangun project bersama. ".repeat(8)}`,
  portfolioUrl: "https://github.com/budi/repo",
  toolchainNarrative: "Next.js, Supabase, dan Cursor.",
};

beforeEach(() => {
  resetRateLimit();
  insertMock.mockReset().mockResolvedValue({ error: null });
  updateMock.mockReset().mockResolvedValue({ error: null });
  existingRow = null;
  notifyMock.mockReset().mockResolvedValue({});
  settings = {
    membership_intake: {
      policy_version: "global-open-v1",
      effective_at: "2020-01-01T00:00:00.000Z",
      minimum_active_days_before_exit: 30,
      block_reapply_after_exit: true,
    },
    positions: { builder: ["Web", "Backend"], creative: ["Video"] },
  };
});

describe("submitProofOfWork (open intake)", () => {
  it("refuses when the positions setting is missing", async () => {
    delete settings.positions;
    const result = await submitProofOfWork(input);
    expect(result).toEqual({ success: false, error: "Daftar posisi belum dikonfigurasi." });
    expect(insertMock).not.toHaveBeenCalled();
  });

  it("rejects a position outside the configured list even if the client was bypassed", async () => {
    const result = await submitProofOfWork({ ...input, track: "Game" });
    expect(result).toEqual({ success: false, error: "Posisi tidak valid untuk divisi yang dipilih." });
    expect(insertMock).not.toHaveBeenCalled();
  });

  it("stores the new profile fields and none of the legacy student fields", async () => {
    const result = await submitProofOfWork({ ...input, secondaryDivision: "creative", secondaryTrack: "Video" });
    expect(result).toEqual({ success: true });
    const row = insertMock.mock.calls[0][0];
    expect(row).toMatchObject({
      id: "u1",
      full_name: "Budi Santoso",
      campus: "Universitas Contoh",
      affiliation: "umum",
      phone_wa: "081234567890",
      telegram_username: "budi_dev1",
      division: "builder",
      track: "Web",
      secondary_division: "creative",
      secondary_track: "Video",
      sub_hierarchy: "member-builder",
      registration_status: "pending",
      github_username: "budi",
    });
    expect(row.join_reason).toBe(input.joinReason.trim());
    expect(row).not.toHaveProperty("nim");
    expect(row).not.toHaveProperty("prodi");
    expect(row).not.toHaveProperty("kelas");
  });

  it("falls back to a neutral institution and nulls empty optional fields", async () => {
    await submitProofOfWork({ ...input, institution: "  ", telegramUsername: "" });
    const row = insertMock.mock.calls[0][0];
    expect(row.campus).toBe("Tidak disebutkan");
    expect(row.telegram_username).toBeNull();
    expect(row.secondary_division).toBeNull();
    expect(row.secondary_track).toBeNull();
  });

  it("stores an empty secondaryDivision as null instead of an empty string", async () => {
    await submitProofOfWork({ ...input, secondaryDivision: "" as never });
    expect(insertMock.mock.calls[0][0].secondary_division).toBeNull();
    expect(insertMock.mock.calls[0][0].secondary_track).toBeNull();
  });

  it("updates the existing row instead of inserting when the applicant already has one", async () => {
    existingRow = { registration_status: "rejected", hierarchy: "member", membership_status: "active", reapply_blocked: false };
    const result = await submitProofOfWork(input);
    expect(result).toEqual({ success: true });
    expect(insertMock).not.toHaveBeenCalled();
    expect(updateMock).toHaveBeenCalledTimes(1);
    const [row, column, value] = updateMock.mock.calls[0];
    expect(column).toBe("id");
    expect(value).toBe("u1");
    expect(row).toMatchObject({ registration_status: "pending", rejection_reason: null });
    expect(row).not.toHaveProperty("id");
  });

  // ON CONFLICT DO UPDATE needs SELECT on every written column; the private ones (email, phone, bio...) have none.
  it("never uses upsert, which breaks on columns the user client cannot select", () => {
    const source = readFileSync("src/app/actions/pow.ts", "utf8");
    expect(source).not.toMatch(/\.upsert\(/);
  });

  it("hides raw database errors from the client", async () => {
    insertMock.mockResolvedValue({ error: { message: "violates check constraint members_join_reason_length_check" } });
    const result = await submitProofOfWork(input);
    expect(result).toEqual({ success: false, error: "Terjadi kesalahan pada server. Silakan coba lagi." });
  });

  it("alerts maintainers without student-only wording and truncates the reason", async () => {
    await submitProofOfWork(input);
    const [title, text] = notifyMock.mock.calls[0] as [string, string];
    expect(title).toBe("Pendaftar baru");
    expect(text).not.toMatch(/Mahasiswa|NIM/);
    expect(text).toContain("Web");
    expect(text).toContain("umum");
    const reasonLine = text.split("\n").find((line) => line.startsWith("Alasan: ")) ?? "";
    expect(reasonLine.length).toBeLessThanOrEqual("Alasan: ".length + 320);
  });

  it("stops a sixth submission within the hour before it can alert maintainers", async () => {
    for (let attempt = 0; attempt < 5; attempt += 1) {
      expect(await submitProofOfWork(input)).toEqual({ success: true });
    }
    notifyMock.mockClear();
    insertMock.mockClear();

    const result = await submitProofOfWork(input);
    expect(result.success).toBe(false);
    expect(result).toMatchObject({ error: expect.stringContaining("Terlalu banyak") });
    expect(notifyMock).not.toHaveBeenCalled();
    expect(insertMock).not.toHaveBeenCalled();
  });

  it("escapes applicant text so a crafted reason cannot forge a Discord alert", async () => {
    await submitProofOfWork({
      ...input,
      fullName: "**ADMIN** <@&123456789012345678>",
      joinReason: `${"Saya ingin belajar dan membangun project bersama. ".repeat(2)}[klik](https://evil.example)`,
    });
    const [, text] = notifyMock.mock.calls[0] as [string, string];
    expect(text).not.toContain("<@&123456789012345678>");
    expect(text).toContain("\\*\\*ADMIN\\*\\*");
    expect(text).toContain("\\[klik\\](https://evil.example)");
  });
});
