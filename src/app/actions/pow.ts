"use server";

import { createClient } from "@/lib/supabase/server";
import { notifyMaintainers } from "@/lib/notify";
import { PoWInput, normalizeTelegram, validatePoWSubmission } from "@/lib/validation";
import { normalizeLocale } from "@/lib/locale";
import { POSITIONS_SETTING_KEY, parsePositions } from "@/lib/positions";
import { canSubmitIntake } from "@/lib/membership";
import { hitRateLimit } from "@/lib/security/rate-limit";
import { buildAlertText } from "@/lib/security/discord-text";
import type { MembershipIntakePolicy } from "@/types/database";

const MESSAGES: Record<"id" | "en", { noSession: string; noPositions: string; noIntake: string; generic: string; rateLimited(seconds: number): string }> = {
  id: {
    noSession: "Sesi tidak ditemukan. Silakan login kembali dengan GitHub.",
    noPositions: "Daftar posisi belum dikonfigurasi.",
    noIntake: "Konfigurasi pendaftaran sedang tidak tersedia.",
    generic: "Terjadi kesalahan pada server. Silakan coba lagi.",
    rateLimited: (seconds) => `Terlalu banyak percobaan pengiriman. Coba lagi dalam ${Math.ceil(seconds / 60)} menit.`,
  },
  en: {
    noSession: "No session found. Please sign in with GitHub again.",
    noPositions: "The position list has not been configured.",
    noIntake: "Registration is currently unavailable.",
    generic: "Something went wrong on the server. Please try again.",
    rateLimited: (seconds) => `Too many submissions. Try again in ${Math.ceil(seconds / 60)} minute(s).`,
  },
};
const NO_INSTITUTION = "Tidak disebutkan";
const REASON_PREVIEW_LENGTH = 300;
/** Five submissions per hour per account: enough to fix a typo, far too few to flood the alert channels. */
const SUBMIT_LIMIT = { limit: 5, windowMs: 60 * 60 * 1000 };
/** While a submission is pending review, edits are saved silently; maintainers are alerted at most once a day. */
const PENDING_NOTIFY_COOLDOWN_MS = 24 * 60 * 60 * 1000;

function socialUrl(value: string | undefined, base: string): string | null {
  const trimmed = value?.trim();
  if (!trimmed) return null;
  return trimmed.startsWith("http") ? trimmed : `${base}${trimmed.replace(/^@/, "")}`;
}

/** `language` comes from the client, so anything other than "en" means Indonesian. */
export async function submitProofOfWork(data: PoWInput, language?: unknown) {
  const locale = normalizeLocale(language);
  const text = MESSAGES[locale];
  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return { success: false, error: text.noSession };
  }

  // Every submission sends an email and a Discord alert; cap it per account before doing any work.
  const quota = hitRateLimit(`intake:${user.id}`, SUBMIT_LIMIT);
  if (!quota.allowed) {
    return { success: false, error: text.rateLimited(quota.retryAfterSeconds) };
  }

  const { data: positionsSetting } = await supabase
    .from("community_settings")
    .select("value")
    .eq("key", POSITIONS_SETTING_KEY)
    .single();
  const positions = parsePositions(positionsSetting?.value);
  if (!positions) {
    return { success: false, error: text.noPositions };
  }

  const validation = validatePoWSubmission(data, positions, locale);
  if (!validation.isValid) {
    return { success: false, error: validation.error };
  }

  const { data: setting, error: settingError } = await supabase
    .from("community_settings")
    .select("value")
    .eq("key", "membership_intake")
    .single();

  if (settingError || !setting?.value) {
    return { success: false, error: text.noIntake };
  }

  const policy = setting.value as MembershipIntakePolicy;
  const { data: existing } = await supabase
    .from("members")
    .select("registration_status, hierarchy, membership_status, reapply_blocked, created_at, reviewed_at, updated_at")
    .eq("id", user.id)
    .maybeSingle();

  const intakeDecision = canSubmitIntake(existing, policy, new Date(), locale);
  if (!intakeDecision.allowed) {
    return { success: false, error: intakeDecision.reason };
  }

  // A pending applicant may correct their submission, but that must not page the maintainers again.
  const lastUpdate = existing?.updated_at ? Date.parse(existing.updated_at) : Number.NaN;
  const alreadyAlerted =
    existing?.registration_status === "pending" &&
    !Number.isNaN(lastUpdate) &&
    Date.now() - lastUpdate < PENDING_NOTIFY_COOLDOWN_MS;

  const githubUsername =
    user.user_metadata?.user_name ||
    user.user_metadata?.preferred_username ||
    user.email?.split("@")[0] ||
    "user";

  const avatarUrl = user.user_metadata?.avatar_url || null;
  const institution = data.institution?.trim() || NO_INSTITUTION;
  const joinReason = data.joinReason.trim();
  const telegram = normalizeTelegram(data.telegramUsername);

  // Insert or update the pending profile in public.members.
  // Deliberately not an upsert: ON CONFLICT DO UPDATE needs SELECT on every column it writes, and the private
  // columns (email, phone, join_reason, bio, ...) are not selectable by the user client.
  const profile = {
    email: user.email || null,
    full_name: data.fullName.trim(),
    avatar_url: avatarUrl,
    campus: institution,
    affiliation: data.affiliation,
    phone_wa: data.phoneWa.trim(),
    telegram_username: telegram,
    join_reason: joinReason,
    bio: data.toolchainNarrative.trim(),
    hierarchy: "member",
    sub_hierarchy: `member-${data.division}`,
    division: data.division,
    track: data.track,
    secondary_division: data.secondaryDivision || null,
    secondary_track: data.secondaryDivision ? data.secondaryTrack ?? null : null,
    github_username: githubUsername,
    github_url: `https://github.com/${githubUsername}`,
    portfolio_url: data.portfolioUrl.trim(),
    website_url: data.websiteUrl?.trim() || null,
    linkedin_url: data.linkedinUrl?.trim() || null,
    instagram_url: socialUrl(data.instagramUrl, "https://instagram.com/"),
    threads_url: socialUrl(data.threadsUrl, "https://threads.net/@"),
    x_url: socialUrl(data.xUrl, "https://x.com/"),
    registration_status: "pending",
    rejection_reason: null,
    reviewed_by: null,
    reviewed_at: null,
    is_active: true,
    updated_at: new Date().toISOString(),
  };
  const { error: dbError } = existing
    ? await supabase.from("members").update(profile).eq("id", user.id)
    : await supabase.from("members").insert({ id: user.id, ...profile });

  if (dbError) {
    console.error("[pow:submitProofOfWork]", dbError.message);
    return { success: false, error: text.generic };
  }

  const reasonPreview =
    joinReason.length > REASON_PREVIEW_LENGTH ? `${joinReason.slice(0, REASON_PREVIEW_LENGTH)}...` : joinReason;

  if (!alreadyAlerted) {
    // Values are applicant-controlled: escape each one so it cannot fake structure in the channel.
    const body = buildAlertText([
      ["Nama", data.fullName],
      ["Status", `${data.affiliation}${institution !== NO_INSTITUTION ? ` (${institution})` : ""}`],
      ["GitHub", `@${githubUsername}`],
      ["Divisi", `${data.division} (${data.track})${data.secondaryDivision ? ` + ${data.secondaryDivision} (${data.secondaryTrack})` : ""}`],
      ["Portofolio", data.portfolioUrl],
      ["Alasan", reasonPreview],
    ]);
    await notifyMaintainers("Pendaftar baru", `${body}\n\nReview di: https://muaraai.com/admin/review`);
  }

  return { success: true };
}
