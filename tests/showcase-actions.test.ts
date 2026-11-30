import { beforeEach, describe, expect, it, vi } from "vitest";

const ID = "11111111-1111-4111-8111-111111111111";
let maintainer: unknown = null;
let dbError: unknown = null;
let kindOfItem: string | null = "project";
const ops: { op: string; args: unknown[] }[] = [];
const revalidate = vi.fn();
const syncMock = vi.fn<(...args: unknown[]) => Promise<unknown>>();

vi.mock("next/cache", () => ({ revalidatePath: (...args: unknown[]) => revalidate(...args) }));
vi.mock("@/lib/supabase/admin", () => ({ getMaintainerClient: async () => maintainer }));
vi.mock("@/lib/showcase-sync", () => ({ syncShowcaseRepos: (...args: unknown[]) => syncMock(...args) }));

import { createKarya, deleteKarya, saveShowcaseItem, setShowcaseStatus, syncShowcase } from "../src/app/actions/showcase";

function client() {
  const from = () => {
    const builder: Record<string, unknown> = {};
    for (const op of ["select", "insert", "update", "delete", "eq"]) {
      builder[op] = (...args: unknown[]) => {
        ops.push({ op, args });
        return builder;
      };
    }
    builder.maybeSingle = async () => ({ data: kindOfItem ? { kind: kindOfItem } : null });
    builder.then = (resolve: (value: unknown) => unknown) => resolve({ error: dbError });
    return builder;
  };
  return { from };
}

beforeEach(() => {
  maintainer = client();
  dbError = null;
  kindOfItem = "project";
  ops.length = 0;
  revalidate.mockClear();
  syncMock.mockReset().mockResolvedValue({ ok: true, inserted: 2, updated: 5, missing: 1 });
});

describe("showcase actions", () => {
  it("are for maintainers only", async () => {
    maintainer = null;
    for (const run of [() => syncShowcase(), () => setShowcaseStatus(ID, "published"), () => saveShowcaseItem(ID, {}), () => createKarya({}), () => deleteKarya(ID)]) {
      await expect(run()).rejects.toThrow("Forbidden");
    }
    expect(ops).toEqual([]);
  });

  it("syncs and refreshes the public pages", async () => {
    expect(await syncShowcase()).toEqual({ success: true, inserted: 2, updated: 5, missing: 1 });
    expect(revalidate).toHaveBeenCalledWith("/projects");
    expect(revalidate).toHaveBeenCalledWith("/karya");
    syncMock.mockResolvedValue({ ok: false, error: "Gagal membaca repo dari GitHub. Coba lagi." });
    expect(await syncShowcase()).toEqual({ success: false, error: "Gagal membaca repo dari GitHub. Coba lagi." });
  });

  it("publishes or hides an item, and rejects anything else", async () => {
    expect(await setShowcaseStatus(ID, "published")).toEqual({ success: true });
    expect(ops.find((op) => op.op === "update")!.args[0]).toMatchObject({ status: "published" });
    for (const bad of ["live", "", undefined]) expect(await setShowcaseStatus(ID, bad)).toMatchObject({ success: false });
    expect(await setShowcaseStatus("not-a-uuid", "published")).toMatchObject({ success: false });
  });

  it("saves only the admin-controlled fields of a repo, never GitHub's", async () => {
    expect(await saveShowcaseItem(ID, { title: "Nama", description: "Deskripsi", link_url: "https://web.dev", featured: true, sort_order: 3, gh_stars: 999, status: "published" })).toEqual({ success: true });
    const patch = ops.find((op) => op.op === "update")!.args[0] as Record<string, unknown>;
    expect(patch).toMatchObject({ title: "Nama", description: "Deskripsi", link_url: "https://web.dev", featured: true, sort_order: 3 });
    for (const field of ["gh_stars", "status", "repo_name"]) expect(patch).not.toHaveProperty(field);
  });

  it("rejects an unsafe link and an item that does not exist", async () => {
    expect(await saveShowcaseItem(ID, { link_url: "javascript:alert(1)" })).toMatchObject({ success: false });
    kindOfItem = null;
    expect(await saveShowcaseItem(ID, { title: "x" })).toEqual({ success: false, error: "Item tidak ditemukan." });
  });

  it("creates a karya as pending and requires a title and an https link", async () => {
    expect(await createKarya({ title: "Poster", link_url: "https://behance.net/p", creator_name: "Sari" })).toEqual({ success: true });
    expect(ops.find((op) => op.op === "insert")!.args[0]).toMatchObject({ kind: "karya", source: "manual", status: "pending", title: "Poster" });
    ops.length = 0;
    expect(await createKarya({ title: "Poster" })).toMatchObject({ success: false });
    expect(ops).toEqual([]);
  });

  it("deletes only karya", async () => {
    expect(await deleteKarya(ID)).toEqual({ success: true });
    expect(ops.filter((op) => op.op === "eq").map((op) => op.args)).toEqual([["id", ID], ["kind", "karya"]]);
  });

  it("hides raw database errors", async () => {
    dbError = { message: "relation x leaked" };
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(await setShowcaseStatus(ID, "hidden")).toEqual({ success: false, error: "Terjadi kesalahan pada server. Silakan coba lagi." });
    spy.mockRestore();
  });
});
