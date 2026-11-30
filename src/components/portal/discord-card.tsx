import React from "react";
import type { Locale } from "@/lib/locale";
import DiscordLinkButton from "./discord-link-button";

export const DISCORD_INVITE_URL = "https://discord.gg/hu9JtHHxw6";

const COPY = {
  id: {
    title: "Discord komunitas",
    intro: "Hubungkan akun Discord supaya role di server (Member, divisi, jabatan) otomatis mengikuti data di portal. Login tetap lewat GitHub.",
    connect: "Hubungkan Discord",
    failed: "Gagal membuka Discord. Coba lagi.",
    connectedAs: (name: string) => `Terhubung sebagai ${name}. Role Discord mengikuti data di portal.`,
    connected: "Akun Discord terhubung. Role Discord mengikuti data di portal.",
    notInServer: "Belum ada di server?",
    join: "Gabung dulu",
    linked: "Discord berhasil terhubung. Role kamu sedang disesuaikan.",
    conflict: "Akun Discord itu sudah terhubung ke anggota lain. Hubungi maintainer kalau ini keliru.",
  },
  en: {
    title: "Community Discord",
    intro: "Connect your Discord account so your roles in the server (Member, division, title) follow your data in the portal. You still sign in with GitHub.",
    connect: "Connect Discord",
    failed: "Could not open Discord. Please try again.",
    connectedAs: (name: string) => `Connected as ${name}. Your Discord roles follow your portal data.`,
    connected: "Discord account connected. Your Discord roles follow your portal data.",
    notInServer: "Not in the server yet?",
    join: "Join first",
    linked: "Discord connected. Your roles are being updated.",
    conflict: "That Discord account is already linked to another member. Contact a maintainer if this is a mistake.",
  },
} as const;

export default function DiscordCard({ locale, linkedName, linked, flash }: { locale: Locale; linkedName: string | null; linked: boolean; flash?: string }) {
  const t = COPY[locale];
  return (
    <section className="px-card bg-white p-6 space-y-3" aria-labelledby="discord-card-title">
      <h2 id="discord-card-title" className="font-display text-base font-bold text-foreground">{t.title}</h2>
      {flash === "linked" && <p role="status" className="text-sm text-emerald-800">{t.linked}</p>}
      {flash === "conflict" && <p role="alert" className="text-sm text-rose-800">{t.conflict}</p>}
      {linked ? (
        <p className="text-sm text-secondary">{linkedName ? t.connectedAs(linkedName) : t.connected}</p>
      ) : (
        <>
          <p className="text-sm text-secondary">{t.intro}</p>
          <DiscordLinkButton label={t.connect} failedText={t.failed} />
        </>
      )}
      <p className="text-xs text-secondary">
        {t.notInServer}{" "}
        <a href={DISCORD_INVITE_URL} target="_blank" rel="noopener noreferrer" className="font-semibold text-muara-ocean hover:underline">
          {t.join}
        </a>
      </p>
    </section>
  );
}
