import { beforeEach, describe, expect, it, vi } from "vitest";

let maintainer: unknown = {};
const buildMock = vi.fn<(...args: unknown[]) => Promise<unknown>>();
const applyMock = vi.fn<(...args: unknown[]) => Promise<unknown>>();

vi.mock("@/lib/supabase/admin", () => ({ getMaintainerClient: async () => maintainer }));
vi.mock("@/lib/discord-sync", () => ({
  buildDiscordPlan: (...args: unknown[]) => buildMock(...args),
  applyDiscordPlan: (...args: unknown[]) => applyMock(...args),
}));

import { applyDiscordSync, previewDiscordSync } from "../src/app/actions/discord-sync";

const plan = {
  add: [{ memberId: "m1", userId: "200000000000000001", role: "Builder", roleId: "100000000000000007" }],
  remove: [{ memberId: "m2", userId: "200000000000000002", role: "Maintainer", roleId: "100000000000000003" }],
  notInServer: ["m3"],
  unreadable: [],
  unlinked: 4,
  missingRoles: ["Cybersecurity"],
};
const built = { ok: true, plan, names: { m1: "Budi", m2: "Sari", m3: "Dewi" } };

beforeEach(() => {
  maintainer = {};
  buildMock.mockReset().mockResolvedValue(built);
  applyMock.mockReset().mockResolvedValue({ added: 1, removed: 1, failures: [] });
});

describe("Discord sync actions", () => {
  it("are for maintainers only", async () => {
    maintainer = null;
    await expect(previewDiscordSync()).rejects.toThrow("Forbidden");
    await expect(applyDiscordSync()).rejects.toThrow("Forbidden");
    expect(buildMock).not.toHaveBeenCalled();
  });

  it("preview shows names, never Discord ids", async () => {
    const response = await previewDiscordSync();
    expect(response).toEqual({
      success: true,
      preview: {
        add: [{ name: "Budi", role: "Builder" }],
        remove: [{ name: "Sari", role: "Maintainer" }],
        notInServer: ["Dewi"],
        unreadable: [],
        unlinked: 4,
        missingRoles: ["Cybersecurity"],
      },
    });
    expect(JSON.stringify(response)).not.toContain("2000000000");
  });

  it("passes a planning error through instead of pretending nothing changes", async () => {
    buildMock.mockResolvedValue({ ok: false, error: "Peta role Discord belum diatur." });
    expect(await previewDiscordSync()).toEqual({ success: false, error: "Peta role Discord belum diatur." });
    expect(await applyDiscordSync()).toEqual({ success: false, error: "Peta role Discord belum diatur." });
    expect(applyMock).not.toHaveBeenCalled();
  });

  it("applies a plan it just built on the server and reports failures by name", async () => {
    applyMock.mockResolvedValue({ added: 0, removed: 1, failures: [{ action: "add", memberId: "m1", role: "Builder" }] });
    const response = await applyDiscordSync();
    expect(applyMock.mock.calls[0][0]).toBe(plan);
    expect(response).toEqual({ success: false, applied: { added: 0, removed: 1 }, failures: [{ action: "add", name: "Budi", role: "Builder" }] });
  });
});
