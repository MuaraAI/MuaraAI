import React from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { GITHUB_ORG_URL } from "@/lib/constants";
import ProductList from "@/components/landing/product-list";
import CommunityRepos from "@/components/showcase/community-repos";
import { PageHeader } from "@/components/ui/section";
import Icon from "@/components/ui/icon";

// Stars and the approved repos are refreshed every few minutes.
export const revalidate = 300;

export const metadata: Metadata = {
  title: "Project | MuaraAI",
  description: "Produk komunitas MuaraAI: Mira, FluxCode, dan yang segera hadir.",
};

export default async function ProjectsPage() {
  // Called like a function (not as <CommunityRepos />) so the async server component also renders in tests.
  const communityRepos = await CommunityRepos({ locale: "id" });

  return (
    <div className="mx-auto max-w-[100rem] px-4 py-12 sm:px-6 sm:py-16 lg:px-8">
      <PageHeader
        eyebrow="Project"
        title="Project MuaraAI"
        description="Produk utama komunitas. Pilih satu, baca README-nya, lalu buka PR pertamamu."
        actions={
          <a href={GITHUB_ORG_URL} target="_blank" rel="noopener noreferrer" className="px-btn inline-flex w-fit items-center gap-2 px-5 py-2.5 text-xs font-bold">
            <Icon name="github" className="h-4 w-4" />
            <span>Buka di GitHub</span>
          </a>
        }
      />

      <ProductList />

      {communityRepos}

      <p className="mt-10 text-sm text-secondary">
        Mencari karya kreatif?{" "}
        <Link href="/karya" className="font-semibold text-muara-ocean hover:underline">
          Lihat karya Creative dari komunitas
        </Link>
        .
      </p>
    </div>
  );
}
