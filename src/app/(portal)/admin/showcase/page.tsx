import React from "react";
import { redirect } from "next/navigation";
import { getMaintainerClient } from "@/lib/supabase/admin";
import { PortalHeader } from "@/components/ui/section";
import { SHOWCASE_COLUMNS, type ShowcaseRow } from "@/lib/showcase";
import ShowcaseAdmin from "./showcase-admin";

export const dynamic = "force-dynamic";

export default async function AdminShowcasePage() {
  const admin = await getMaintainerClient();
  if (!admin) redirect("/dashboard");

  const { data } = await admin.from("showcase_items").select(SHOWCASE_COLUMNS).order("created_at", { ascending: false });

  return (
    <div className="space-y-8">
      <PortalHeader eyebrow="Maintainer workspace" title="Showcase">
        Pilih repo dan karya yang tampil di halaman Project dan Karya. Tidak ada yang tampil sebelum kamu setujui.
      </PortalHeader>
      <ShowcaseAdmin initialItems={(data ?? []) as ShowcaseRow[]} />
    </div>
  );
}
