import React from "react";
import Link from "next/link";
import { GITHUB_ORG_URL } from "@/lib/constants";
import { toView, type ShowcaseView } from "@/lib/showcase";
import { loadPublishedShowcase } from "@/lib/showcase-public";
import { PageHeader } from "@/components/ui/section";
import Icon from "@/components/ui/icon";
import { normalizeLocale, type Locale } from "@/lib/locale";

const CREATIVE_REPO_URL = `${GITHUB_ORG_URL}/creative-assets`;

const COPY = {
  id: {
    title: "Karya",
    description: "Hasil karya anggota divisi Creative: desain, video, tulisan, dan ide. Dipilih dan ditayangkan oleh maintainer.",
    mainProjects: "Lihat project utama",
    mainProjectsHref: "/projects",
    failed: "Daftar karya belum bisa dimuat sekarang. Coba lagi sebentar lagi.",
    empty: "Belum ada karya yang ditayangkan.",
    by: (name: string) => `oleh ${name}`,
    open: "Lihat karya",
    ownTitle: "Punya karya sendiri?",
    ownText: "Kirim lewat pull request berlabel karya-baru ke repo creative-assets. Karya yang sudah di-merge dihitung sebagai kontribusimu, dan maintainer memilih mana yang tayang di sini.",
    github: "Buka di GitHub",
  },
  en: {
    title: "Works",
    description: "Work from the Creative division: design, video, writing, and ideas. Picked and published by the maintainers.",
    mainProjects: "See the main projects",
    mainProjectsHref: "/en",
    failed: "The list of works cannot be loaded right now. Please try again in a moment.",
    empty: "No works have been published yet.",
    by: (name: string) => `by ${name}`,
    open: "View work",
    ownTitle: "Have your own work?",
    ownText: "Send it as a pull request labelled karya-baru to the creative-assets repo. Merged work counts toward your contribution, and the maintainers choose what is published here.",
    github: "Open on GitHub",
  },
} as const;

/** The Works page body, shared by /karya (Indonesian) and /en/karya (English). Only works a maintainer published are shown. */
export default async function KaryaView({ locale }: { locale: Locale }) {
  const t = COPY[normalizeLocale(locale)];
  const { rows, ok } = await loadPublishedShowcase("karya");
  const works = rows.map((row) => toView(row)).filter((view): view is ShowcaseView => view !== null);

  return (
    <div className="mx-auto max-w-[100rem] px-4 py-12 sm:px-6 sm:py-16 lg:px-8">
      <PageHeader
        eyebrow={t.title}
        title={t.title}
        description={t.description}
        actions={
          <Link href={t.mainProjectsHref} className="px-btn-ghost inline-flex w-fit items-center gap-2 px-5 py-2.5 text-xs font-bold">
            <span>{t.mainProjects}</span>
            <Icon name="arrow_forward" className="h-4 w-4" />
          </Link>
        }
      />

      {!ok ? (
        <p role="alert" className="text-sm text-secondary">{t.failed}</p>
      ) : works.length === 0 ? (
        <p className="text-sm text-secondary">{t.empty}</p>
      ) : (
        <ul className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {works.map((work) => (
            <li key={work.id} className="px-card flex flex-col bg-white">
              {work.imageUrl ? (
                // Admin-chosen https image from any host, so next/image's allow-list does not apply.
                // eslint-disable-next-line @next/next/no-img-element
                <img src={work.imageUrl} alt={work.title} loading="lazy" className="aspect-[16/10] w-full border-b-2 border-[#163A55] object-cover" />
              ) : null}
              <div className="flex flex-1 flex-col justify-between p-5">
                <div>
                  <h2 className="font-display text-base font-semibold text-foreground">{work.title}</h2>
                  {work.creator ? <p className="mt-1 text-xs text-secondary">{t.by(work.creator)}</p> : null}
                  {work.description ? <p className="mt-2 text-sm text-secondary">{work.description}</p> : null}
                </div>
                <a href={work.url} target="_blank" rel="noopener noreferrer" className="mt-5 inline-flex w-fit items-center gap-1.5 font-mono text-xs font-bold text-muara-ocean hover:text-foreground">
                  <Icon name="open_in_new" className="h-4 w-4" />
                  <span>{t.open}</span>
                </a>
              </div>
            </li>
          ))}
        </ul>
      )}

      <section className="px-frame mt-14 flex flex-col gap-4 bg-surface-alt p-6 [--px-line:#CFE2EE] sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="font-display text-base font-bold text-foreground">{t.ownTitle}</h2>
          <p className="mt-1 max-w-xl text-sm text-secondary">{t.ownText}</p>
        </div>
        <a href={CREATIVE_REPO_URL} target="_blank" rel="noopener noreferrer" className="px-btn inline-flex w-fit shrink-0 items-center gap-2 px-5 py-2.5 text-xs font-bold">
          <Icon name="github" className="h-4 w-4" />
          <span>{t.github}</span>
        </a>
      </section>
    </div>
  );
}
