import { createPrivilegedClient } from "@/lib/supabase/admin";
import { SHOWCASE_COLUMNS, type ShowcaseKind, type ShowcaseRow } from "@/lib/showcase";

/** Published items only (and, for repos, only ones GitHub still has). Never throws: a failure is `ok: false`, not a crash. */
export async function loadPublishedShowcase(kind: ShowcaseKind): Promise<{ rows: ShowcaseRow[]; ok: boolean }> {
  try {
    const client = await createPrivilegedClient();
    let query = client.from("showcase_items").select(SHOWCASE_COLUMNS).eq("kind", kind).eq("status", "published");
    if (kind === "project") query = query.eq("gh_missing", false);
    const { data, error } = await query
      .order("featured", { ascending: false })
      .order("sort_order", { ascending: true })
      .order("created_at", { ascending: false });
    if (error || !data) return { rows: [], ok: false };
    return { rows: data as unknown as ShowcaseRow[], ok: true };
  } catch {
    return { rows: [], ok: false };
  }
}
