import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "../src/app/api/health/route";

const ENV = {
  NEXT_PUBLIC_SUPABASE_URL: "https://project-ref.supabase.co",
  NEXT_PUBLIC_SUPABASE_ANON_KEY: "anon-key-value",
  SUPABASE_SERVICE_ROLE_KEY: "service-role-value",
  GITHUB_ORG_TOKEN: "github-token-value",
  CRON_SECRET: "cron-secret-value",
};

const setAllEnv = () => Object.entries(ENV).forEach(([key, value]) => (process.env[key] = value));
const clearAllEnv = () => Object.keys(ENV).forEach((key) => delete process.env[key]);

beforeEach(() => {
  setAllEnv();
  vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 200 })));
});

afterEach(() => {
  clearAllEnv();
  vi.unstubAllGlobals();
});

describe("GET /api/health", () => {
  it("returns 200 when every dependency answers", async () => {
    const response = await GET();
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toMatchObject({ ok: true, supabase: "ok", missing: [], configured: 5, expected: 5 });
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it("probes the REST root of the configured project with the anon key", async () => {
    await GET();
    const [url, init] = (globalThis.fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(url).toBe("https://project-ref.supabase.co/rest/v1/");
    expect((init as RequestInit).headers).toMatchObject({
      apikey: "anon-key-value",
      Authorization: "Bearer anon-key-value",
    });
  });

  it("returns 503 when Supabase rejects the key", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("nope", { status: 401 })));
    const response = await GET();
    expect(response.status).toBe(503);
    expect((await response.json()).supabase).toBe("error");
  });

  it("returns 503 when Supabase cannot be reached", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new Error("ENOTFOUND"))));
    const response = await GET();
    expect(response.status).toBe(503);
    expect((await response.json()).supabase).toBe("error");
  });

  it("names missing env vars without leaking any value", async () => {
    delete process.env.CRON_SECRET;
    delete process.env.GITHUB_ORG_TOKEN;

    const response = await GET();
    const body = await response.json();
    expect(response.status).toBe(503);
    expect(body.ok).toBe(false);
    expect(body.missing).toEqual(["GITHUB_ORG_TOKEN", "CRON_SECRET"]);

    const raw = JSON.stringify(body);
    for (const value of Object.values(ENV)) {
      if (value === "github-token-value" || value === "cron-secret-value") continue;
      expect(raw).not.toContain(value);
    }
  });

  it("marks Supabase as missing rather than failing when the project is not configured", async () => {
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const response = await GET();
    expect((await response.json()).supabase).toBe("missing");
    expect(response.status).toBe(503);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
