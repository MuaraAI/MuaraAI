/**
 * Applicant-controlled text (name, institution, reason, URLs) ends up inside a Discord webhook
 * message that maintainers read as if it came from the portal. Discord renders Markdown and
 * mentions there, so a crafted reason can fake an alert, hide a masked link or ping a role.
 * `allowed_mentions: { parse: [] }` already stops real pings; this strips the remaining structure.
 */

const CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;
/** Structurally meaningful entities Discord would render (mention, timestamp, custom emoji, channel). */
const ENTITIES = /<(@[!&]?|#|t:|a:|id:)[^>\n]{0,80}>/g;
const MARKDOWN = /[\\`*_~|>[\]#]/g;
/** Private-use character: survives Markdown escaping, then becomes the readable placeholder at the end. */
const MENTION = "\uE000";

const neutralize = (value: string) =>
  value.replace(CONTROL_CHARS, "").replace(ENTITIES, MENTION).replace(MARKDOWN, (character) => `\\${character}`).replaceAll(MENTION, "[mention]");

/** One field, on one line: values cannot forge a label or a new message line. */
export function sanitizeDiscordText(value: string, maxLength = 600): string {
  const cleaned = neutralize(value).replace(/\s*\n+\s*/g, " ").trim();
  return cleaned.length > maxLength ? `${cleaned.slice(0, maxLength)}...` : cleaned;
}

/** A whole alert body: keeps the newlines the caller built, but neutralizes what a value can inject. */
export function sanitizeDiscordBlock(value: string, maxLength = 1800): string {
  const cleaned = neutralize(value).replace(/\n{3,}/g, "\n\n").trim();
  return cleaned.length > maxLength ? `${cleaned.slice(0, maxLength)}...` : cleaned;
}

/**
 * Builds the alert body from labelled parts. Each value is sanitized separately so a value that
 * contains a newline cannot push the next label onto its own forged line.
 */
export function buildAlertText(parts: Array<[label: string, value: string | null | undefined]>): string {
  return parts
    .filter(([, value]) => value !== null && value !== undefined && String(value).trim() !== "")
    .map(([label, value]) => `${label}: ${sanitizeDiscordText(String(value), 320)}`)
    .join("\n");
}
