// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

let user: Record<string, unknown> = {};
const signOut = vi.fn(async () => ({}));
const recordMock = vi.fn<(...args: unknown[]) => Promise<string>>();
const syncMock = vi.fn<(...args: unknown[]) => Promise<void>>(async () => undefined);

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { exchangeCodeForSession: async () => ({ error: null }), getUser: async () => ({ data: { user } }), signOut },
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { id: "u1", registration_status: "approved" } }) }) }) }),
  }),
}));
vi.mock("@/lib/supabase/admin", () => ({ createPrivilegedClient: async () => ({}) }));
vi.mock("@/lib/discord-link", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/lib/discord-link")>()),
  recordDiscordIdentity: (...args: unknown[]) => recordMock(...args),
}));
vi.mock("@/lib/discord-sync", () => ({ syncMemberDiscordRoles: (...args: unknown[]) => syncMock(...args) }));

import { GET } from "../src/app/api/auth/callback/route";

const go = async () => (await GET(new Request("https://muaraai.com/api/auth/callback?code=x"))).headers.get("location");
// After "Connect Discord" Supabase reports the latest sign-in as Discord, whatever the account was created with.
const linkedUser = (lastProvider: string) => ({
  id: "u1",
  app_metadata: { provider: lastProvider },
  identities: [
    { provider: "github", id: "1", identity_data: {} },
    { provider: "discord", id: "x", identity_data: { provider_id: "200000000000000001" } },
  ],
});

beforeEach(() => {
  signOut.mockClear();
  recordMock.mockReset().mockResolvedValue("linked");
  syncMock.mockClear();
});

describe("auth callback with Discord", () => {
  it("signs out an account that has no GitHub identity, so Discord is never a way in", async () => {
    user = { id: "u9", app_metadata: { provider: "discord" }, identities: [{ provider: "discord", id: "x", identity_data: { provider_id: "200000000000000001" } }] };
    expect(await go()).toBe("https://muaraai.com/login?error=oauth_failed");
    expect(signOut).toHaveBeenCalled();
    expect(recordMock).not.toHaveBeenCalled();
  });

  it("stores the Discord account of a GitHub user who just linked it (their last sign-in reads as Discord) and syncs their roles", async () => {
    user = linkedUser("discord");
    expect(await go()).toBe("https://muaraai.com/dashboard?discord=linked");
    expect(recordMock).toHaveBeenCalledTimes(1);
    expect(syncMock).toHaveBeenCalledTimes(1);
  });

  it("reports a Discord account that already belongs to someone else, without syncing", async () => {
    user = linkedUser("discord");
    recordMock.mockResolvedValue("conflict");
    expect(await go()).toBe("https://muaraai.com/dashboard?discord=conflict");
    expect(syncMock).not.toHaveBeenCalled();
  });

  it("does not touch Discord for a plain GitHub sign-in", async () => {
    user = { id: "u1", app_metadata: { provider: "github" }, identities: [{ provider: "github", id: "1" }] };
    expect(await go()).toBe("https://muaraai.com/dashboard");
    expect(recordMock).not.toHaveBeenCalled();
  });
});
