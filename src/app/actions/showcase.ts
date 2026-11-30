"use server";

import { revalidatePath } from "next/cache";
import { getMaintainerClient } from "@/lib/supabase/admin";
import { GITHUB_ORG_URL } from "@/lib/constants";
import { SHOWCASE_STATUSES, validateShowcaseInput, type ShowcaseKind, type ShowcaseStatus } from "@/lib/showcase";
import { syncShowcaseRepos } from "@/lib/showcase-sync";

const ORG = GITHUB_ORG_URL.split("/").pop() ?? "MuaraAI";
const PUBLIC_PATHS = ["/projects", "/karya", "/en/karya"];
const GENERIC_ERROR = "Terjadi kesalahan pada server. Silakan coba lagi.";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Outcome = { success: true } | { success: false; error: string };

async function maintainerClient() {
  const client = await getMaintainerClient();
  if (!client) throw new Error("Forbidden: Maintainer access required");
  return client;
}

const refreshPublicPages = () => PUBLIC_PATHS.forEach((path) => revalidatePath(path));

const fail = (scope: string, error: { message: string }): Outcome => {
  // Never surface raw database errors to the client; log details server side.
  console.error(`[showcase:${scope}]`, error.message);
  return { success: false, error: GENERIC_ERROR };
};

/** Pull the org's public repos in. New ones wait as "pending"; nothing already curated is overwritten. */
export async function syncShowcase(): Promise<{ success: true; inserted: number; updated: number; missing: number } | { success: false; error: string }> {
  const client = await maintainerClient();
  const result = await syncShowcaseRepos(client, ORG, { token: process.env.GITHUB_ORG_TOKEN });
  if (!result.ok) return { success: false, error: result.error };
  refreshPublicPages();
  return { success: true, inserted: result.inserted, updated: result.updated, missing: result.missing };
}

export async function setShowcaseStatus(id: string, status: unknown): Promise<Outcome> {
  const client = await maintainerClient();
  if (!UUID.test(id) || !SHOWCASE_STATUSES.includes(status as ShowcaseStatus)) return { success: false, error: "Data tidak valid." };
  const { error } = await client.from("showcase_items").update({ status, updated_at: new Date().toISOString() }).eq("id", id);
  if (error) return fail("setStatus", error);
  refreshPublicPages();
  return { success: true };
}

/** Edits the admin-controlled fields of one item; GitHub's own fields are never written here. */
export async function saveShowcaseItem(id: string, input: unknown): Promise<Outcome> {
  const client = await maintainerClient();
  if (!UUID.test(id)) return { success: false, error: "Data tidak valid." };
  const { data: item } = await client.from("showcase_items").select("kind").eq("id", id).maybeSingle();
  if (!item) return { success: false, error: "Item tidak ditemukan." };

  const parsed = validateShowcaseInput(input, item.kind as ShowcaseKind);
  if (!parsed.ok) return { success: false, error: parsed.error };
  const { error } = await client.from("showcase_items").update({ ...parsed.value, updated_at: new Date().toISOString() }).eq("id", id);
  if (error) return fail("save", error);
  refreshPublicPages();
  return { success: true };
}

/** A creative work added by hand. It starts as "pending" and only shows once it is published. */
export async function createKarya(input: unknown): Promise<Outcome> {
  const client = await maintainerClient();
  const parsed = validateShowcaseInput(input, "karya");
  if (!parsed.ok) return { success: false, error: parsed.error };
  const { error } = await client.from("showcase_items").insert({ kind: "karya", source: "manual", status: "pending", ...parsed.value });
  if (error) return fail("createKarya", error);
  refreshPublicPages();
  return { success: true };
}

/** Only hand-made karya can be deleted; repos are hidden instead so the sync does not bring them back as new. */
export async function deleteKarya(id: string): Promise<Outcome> {
  const client = await maintainerClient();
  if (!UUID.test(id)) return { success: false, error: "Data tidak valid." };
  const { error } = await client.from("showcase_items").delete().eq("id", id).eq("kind", "karya");
  if (error) return fail("deleteKarya", error);
  refreshPublicPages();
  return { success: true };
}
