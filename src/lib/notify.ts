import { Resend } from "resend";
import { sanitizeDiscordBlock, sanitizeDiscordText } from "@/lib/security/discord-text";

export interface NotifyResult {
  resend?: boolean;
  discord?: boolean;
}

export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[character] ?? character);
}

// Shared plain-text email wrapper so every Resend send escapes interpolations in one place.
export function renderEmailHtml(title: string, body: string): string {
  return `<div style="font-family:sans-serif;padding:16px;"><h2>${escapeHtml(title)}</h2><p style="white-space:pre-wrap;">${escapeHtml(body)}</p></div>`;
}

function truncate(value: string, max: number): string {
  return value.length > max ? `${value.slice(0, max)}` : value;
}

export async function notifyMaintainers(title: string, text: string): Promise<NotifyResult> {
  const result: NotifyResult = {};
  const resendApiKey = process.env.RESEND_API_KEY;
  const maintainerEmail = process.env.MAINTAINER_EMAIL;
  const discordWebhookUrl = process.env.DISCORD_WEBHOOK_URL;
  const tasks: Promise<unknown>[] = [];

  // Headers must stay single-line; the body is HTML-escaped by renderEmailHtml.
  const safeSubject = title.replace(/[\r\n]+/g, " ").slice(0, 150);

  if (resendApiKey && maintainerEmail) {
    const resend = new Resend(resendApiKey);
    tasks.push(resend.emails.send({
      from: "Muara AI Alert <admin@muaraai.com>",
      to: maintainerEmail,
      subject: safeSubject,
      html: renderEmailHtml(title, text),
    }).then(() => { result.resend = true; }).catch(() => { result.resend = false; }));
  }

  if (discordWebhookUrl) {
    // Applicant text reaches this message; strip Markdown/mentions so it cannot forge another alert.
    const content = truncate(`**[MUARA AI ALERT] ${sanitizeDiscordText(title, 200)}**\n${sanitizeDiscordBlock(text, 1700)}`, 2000);
    tasks.push(fetch(discordWebhookUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: AbortSignal.timeout(10_000),
      body: JSON.stringify({
        content,
        allowed_mentions: { parse: [] },
      }),
    }).then((response) => { result.discord = response.ok; }).catch(() => { result.discord = false; }));
  }

  await Promise.allSettled(tasks);
  return result;
}
