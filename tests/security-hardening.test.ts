import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { hitRateLimit, resetRateLimit } from "../src/lib/security/rate-limit";
import { buildAlertText, sanitizeDiscordBlock, sanitizeDiscordText } from "../src/lib/security/discord-text";
import { isMuaraHost } from "../src/lib/constants";
import { siteOrigin } from "../src/lib/site-url";

afterEach(() => {
  resetRateLimit();
  vi.unstubAllEnvs();
});

describe("rate limiter", () => {
  it("allows up to the limit inside one window, then refuses with a retry hint", () => {
    const options = { limit: 3, windowMs: 60_000 };
    const start = 1_000_000;
    expect(hitRateLimit("k", options, start)).toMatchObject({ allowed: true, remaining: 2 });
    expect(hitRateLimit("k", options, start + 1)).toMatchObject({ allowed: true, remaining: 1 });
    expect(hitRateLimit("k", options, start + 2)).toMatchObject({ allowed: true, remaining: 0 });
    expect(hitRateLimit("k", options, start + 3)).toEqual({
      allowed: false,
      remaining: 0,
      retryAfterSeconds: 60,
    });
  });

  it("counts each key separately, so one account cannot lock another out", () => {
    const options = { limit: 1, windowMs: 60_000 };
    expect(hitRateLimit("a", options, 1).allowed).toBe(true);
    expect(hitRateLimit("b", options, 1).allowed).toBe(true);
    expect(hitRateLimit("a", options, 2).allowed).toBe(false);
  });

  it("forgets the window once it has elapsed", () => {
    const options = { limit: 1, windowMs: 1_000 };
    expect(hitRateLimit("k", options, 0).allowed).toBe(true);
    expect(hitRateLimit("k", options, 500).allowed).toBe(false);
    expect(hitRateLimit("k", options, 1_001)).toMatchObject({ allowed: true, remaining: 0 });
  });

  it("fails closed on a nonsensical limit instead of allowing everything", () => {
    expect(hitRateLimit("k", { limit: 0, windowMs: 1_000 }, 0).allowed).toBe(false);
    expect(hitRateLimit("k", { limit: 5, windowMs: 0 }, 0).allowed).toBe(false);
  });
});

describe("Discord alert text", () => {
  it("neutralizes mentions, timestamps and custom emoji the same way for every shape", () => {
    for (const payload of ["<@123>", "<@!123>", "<@&123>", "<#123>", "<t:1700000000:R>", "<a:wave:123>"]) {
      const cleaned = sanitizeDiscordText(payload);
      expect(cleaned).not.toMatch(/<[@#ta]/);
      expect(cleaned).toContain("[mention]");
    }
  });

  it("escapes Markdown so a value cannot bold, quote or mask a link", () => {
    expect(sanitizeDiscordText("**ADMIN** _x_ `code` > quote | pipe")).not.toMatch(/(?<!\\)[*_`>|]/);
    expect(sanitizeDiscordText("[klik](https://evil.example)")).toBe("\\[klik\\](https://evil.example)");
  });

  it("collapses newlines inside a single field so it cannot forge another label", () => {
    expect(sanitizeDiscordText("Budi\nStatus: maintainer")).toBe("Budi Status: maintainer");
  });

  it("strips control characters and truncates with an ellipsis", () => {
    expect(sanitizeDiscordText("a\u0000b\u0007c")).toBe("abc");
    expect(sanitizeDiscordText("x".repeat(50), 10)).toBe(`${"x".repeat(10)}...`);
  });

  it("keeps caller-written line structure in a block but removes excess blank lines", () => {
    const block = sanitizeDiscordBlock("line one\n\n\n\nline two");
    expect(block).toBe("line one\n\nline two");
  });

  it("builds one alert line per filled label, sanitizing each value", () => {
    const text = buildAlertText([
      ["Nama", "Budi <@&1>"],
      ["Kosong", "   "],
      ["Telepon", null],
      ["Alasan", "ingin\nbelajar"],
    ]);
    expect(text.split("\n")).toEqual(["Nama: Budi [mention]", "Alasan: ingin belajar"]);
  });
});

describe("host allow-list", () => {
  it("accepts only muaraai.com and its own subdomains", () => {
    for (const host of ["muaraai.com", "www.muaraai.com", "MUARAAI.COM", "muaraai.com.", "muaraai.com:3000"]) {
      expect(isMuaraHost(host), host).toBe(true);
    }
  });

  it("rejects lookalikes that a suffix test would accept", () => {
    for (const host of ["evilmuaraai.com", "muaraai.com.attacker.tld", "notmuaraai.com", "localhost", ""]) {
      expect(isMuaraHost(host), host).toBe(false);
    }
  });
});

describe("OAuth origin", () => {
  it("uses the configured site URL when it is set", () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://muaraai.com/");
    expect(siteOrigin(new URL("https://evil.example/login"))).toBe("https://muaraai.com");
  });

  it("falls back to the request origin when the configured value is not a bare origin", () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://muaraai.com/some/path");
    expect(siteOrigin(new URL("https://preview.vercel.app/login"))).toBe("https://preview.vercel.app");
  });

  it("falls back to the request origin when nothing is configured", () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "");
    expect(siteOrigin(new URL("http://localhost:3000/login"))).toBe("http://localhost:3000");
  });
});

describe("security hardening migration", () => {
  const sql = readFileSync(
    path.resolve(__dirname, "../supabase/migrations/20261210_security_hardening.sql"),
    "utf8"
  );

  it("pins github_username for non-maintainer writes", () => {
    expect(sql).toMatch(/CREATE OR REPLACE FUNCTION public\.pin_member_identity/);
    expect(sql).toMatch(/SECURITY DEFINER/);
    expect(sql).toMatch(/SET search_path = public/);
    expect(sql).toContain("NEW.github_username := OLD.github_username");
    expect(sql).toMatch(/CREATE TRIGGER trg_pin_member_identity/);
    expect(sql).toMatch(/REVOKE EXECUTE ON FUNCTION public\.pin_member_identity\(\)/);
  });

  it("narrows the definer search_path of the exit RPC", () => {
    expect(sql).toContain("ALTER FUNCTION public.request_membership_exit(text) SET search_path = public, pg_temp");
  });

  it("lets maintainers and the service role through", () => {
    expect(sql).toContain("IF auth.uid() IS NULL OR public.is_maintainer() THEN");
  });

  it("wraps the whole change in one transaction", () => {
    expect(sql.trimStart().startsWith("--")).toBe(true);
    expect(sql).toContain("BEGIN;");
    expect(sql).toContain("COMMIT;");
  });
});
