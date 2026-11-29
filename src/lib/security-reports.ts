export const SEVERITIES = ["critical", "high", "medium", "low"] as const;
export type Severity = (typeof SEVERITIES)[number];
export type ReportStatus = "submitted" | "accepted" | "rejected";

export interface ReportInput {
  title: string;
  repo: string;
  severity: Severity;
  description: string;
  steps: string | null;
}

const REPO_PATTERN = /^[A-Za-z0-9._-]{1,100}$/;
const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");

/** A private security report: nothing here is ever published. */
export function validateReport(input: unknown): { ok: true; value: ReportInput } | { ok: false; error: string } {
  if (typeof input !== "object" || input === null) return { ok: false, error: "Laporan tidak valid." };
  const raw = input as Record<string, unknown>;
  const title = text(raw.title);
  const repo = text(raw.repo);
  const description = text(raw.description);
  const steps = text(raw.steps);

  if (title.length < 5 || title.length > 120) return { ok: false, error: "Judul harus 5–120 karakter." };
  if (!REPO_PATTERN.test(repo)) return { ok: false, error: "Nama repo tidak valid." };
  if (!SEVERITIES.includes(raw.severity as Severity)) return { ok: false, error: "Tingkat keparahan tidak valid." };
  if (description.length < 20 || description.length > 5000) return { ok: false, error: "Deskripsi harus 20–5000 karakter." };
  if (steps.length > 3000) return { ok: false, error: "Langkah reproduksi maksimal 3000 karakter." };

  return { ok: true, value: { title, repo, severity: raw.severity as Severity, description, steps: steps || null } };
}
