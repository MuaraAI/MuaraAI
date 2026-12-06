import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

/** Env vars the app cannot serve traffic without. Names are public (see .env.example); values never are. */
const REQUIRED = [
  "NEXT_PUBLIC_SUPABASE_URL",
  "NEXT_PUBLIC_SUPABASE_ANON_KEY",
  "SUPABASE_SERVICE_ROLE_KEY",
  "GITHUB_ORG_TOKEN",
  "CRON_SECRET",
] as const;

type DependencyStatus = "ok" | "missing" | "error";

/** Reachability + key validity in one call: Supabase answers 200 on the REST root only for a key it accepts. */
async function supabaseStatus(): Promise<DependencyStatus> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return "missing";

  try {
    const response = await fetch(`${url.replace(/\/+$/, "")}/rest/v1/`, {
      headers: { apikey: key, Authorization: `Bearer ${key}` },
      cache: "no-store",
      signal: AbortSignal.timeout(2500),
    });
    return response.ok ? "ok" : "error";
  } catch {
    return "error";
  }
}

/** Ops probe: GET /api/health -> 200 when every dependency answers, 503 otherwise. Booleans only, no secrets. */
export async function GET() {
  const supabase = await supabaseStatus();
  const missing = REQUIRED.filter((key) => !process.env[key]);
  const ok = supabase === "ok" && missing.length === 0;

  return NextResponse.json(
    {
      ok,
      supabase,
      missing,
      configured: REQUIRED.length - missing.length,
      expected: REQUIRED.length,
      uptimeSeconds: Math.round(process.uptime()),
      checkedAt: new Date().toISOString(),
    },
    { status: ok ? 200 : 503, headers: { "Cache-Control": "no-store" } }
  );
}
