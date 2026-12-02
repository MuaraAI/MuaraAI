import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { DISCORD_INVITE_URL } from "../src/lib/constants";

const config = JSON.parse(fs.readFileSync(path.resolve(__dirname, "../vercel.json"), "utf8")) as { redirects?: { source: string; destination: string; permanent: boolean }[] };

describe("muaraai.com/discord short link", () => {
  it("points at the server invite and stays a temporary redirect, so the invite can change without breaking links in bios", () => {
    const redirect = config.redirects?.find((item) => item.source === "/discord");
    expect(redirect).toBeDefined();
    expect(redirect!.destination).toBe(DISCORD_INVITE_URL);
    expect(redirect!.permanent).toBe(false);
    expect(DISCORD_INVITE_URL).toMatch(/^https:\/\/discord\.gg\/[A-Za-z0-9]+$/);
  });

  it("keeps the daily contribution cron", () => {
    expect(JSON.stringify(config)).toContain("/api/cron/contributions");
  });
});
