import type { Metadata } from "next";
import KaryaView from "@/components/karya/karya-view";

export const revalidate = 3600;

export const metadata: Metadata = {
  title: "Works | MuaraAI",
  description: "Work from the MuaraAI Creative division: design, video, writing and ideas, curated by the maintainers.",
  alternates: {
    canonical: "https://muaraai.com/en/karya",
    languages: { id: "https://muaraai.com/karya", en: "https://muaraai.com/en/karya", "x-default": "https://muaraai.com/karya" },
  },
};

export default async function EnglishKaryaPage() {
  return KaryaView({ locale: "en" });
}
