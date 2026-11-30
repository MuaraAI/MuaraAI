import React from "react";
import Icon from "@/components/ui/icon";
import { GITHUB_ORG_URL } from "@/lib/constants";
import { communityContent } from "@/lib/community-content";
import { toView, type ShowcaseView } from "@/lib/showcase";
import { loadPublishedShowcase } from "@/lib/showcase-public";
import { fetchOrgRepoMeta } from "@/lib/showcase-sync";
import type { Locale } from "@/lib/locale";

const GITHUB_ORG = GITHUB_ORG_URL.split("/").pop() ?? "MuaraAI";

const COPY = {
  id: { title: "Repo komunitas", intro: "Repo open source dari anggota dan komunitas, dipilih maintainer. Baca README-nya, lalu buka PR.", site: "Buka web", repo: "Repositori GitHub", stars: (n: number) => `${n} bintang` },
  en: { title: "Community repos", intro: "Open source repos from members and the community, picked by the maintainers. Read the README, then open a PR.", site: "Open site", repo: "Source on GitHub", stars: (n: number) => `${n} ${n === 1 ? "star" : "stars"}` },
} as const;

/** The repos a maintainer approved for the Project page. Stars come live from GitHub (cached a few minutes), not from the database. */
export default async function CommunityRepos({ locale = "id" }: { locale?: Locale }) {
  const t = COPY[locale];
  const { rows, ok } = await loadPublishedShowcase("project");
  if (!ok || rows.length === 0) return null;

  // The main products have their own cards above; never list the same repo twice.
  const featured = new Set(communityContent.products.map((product) => product.repo.toLowerCase()));
  const shown = rows.filter((row) => !featured.has((row.repo_url ?? "").toLowerCase()));
  if (shown.length === 0) return null;

  const live = await fetchOrgRepoMeta(GITHUB_ORG, { token: process.env.GITHUB_ORG_TOKEN });
  const stars = new Map(live.ok ? live.repos.map((repo) => [repo.name, repo.stars] as const) : []);
  const views = shown.map((row) => toView(row, row.repo_name ? stars.get(row.repo_name) : undefined)).filter((view): view is ShowcaseView => view !== null);
  if (views.length === 0) return null;

  return (
    <section className="mt-14" aria-labelledby="community-repos-title">
      <h2 id="community-repos-title" className="font-display text-2xl font-bold text-foreground">{t.title}</h2>
      <p className="mt-2 max-w-2xl text-sm text-secondary">{t.intro}</p>
      <ul className="mt-6 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {views.map((view) => (
          <li key={view.id} className="px-card flex flex-col justify-between bg-white p-5">
            <div>
              <h3 className="font-display text-base font-semibold text-foreground">{view.title}</h3>
              {view.description ? <p className="mt-2 text-sm text-secondary">{view.description}</p> : null}
              {view.topics.length > 0 ? (
                <ul className="mt-3 flex flex-wrap gap-1.5">
                  {view.topics.map((topic) => (
                    <li key={topic} className="px-chip bg-surface-alt px-2 py-0.5 font-mono text-[11px] text-foreground">{topic}</li>
                  ))}
                </ul>
              ) : null}
            </div>
            <div className="mt-5 space-y-2">
              <p className="flex flex-wrap items-center gap-x-3 text-xs text-secondary">
                {view.language ? <span className="font-mono">{view.language}</span> : null}
                <span>{t.stars(view.stars)}</span>
              </p>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                {view.homepage ? (
                  <a href={view.homepage} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 font-mono text-xs font-bold text-muara-ocean hover:text-foreground">
                    <Icon name="open_in_new" className="h-4 w-4" />
                    <span>{t.site}</span>
                  </a>
                ) : null}
                <a href={view.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 font-mono text-xs font-semibold text-secondary hover:text-foreground">
                  <Icon name="code" className="h-4 w-4" />
                  <span>{t.repo}</span>
                </a>
              </div>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
