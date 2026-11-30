import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import React from "react";

const syncShowcase = vi.fn<(...args: unknown[]) => Promise<unknown>>();
const setShowcaseStatus = vi.fn<(...args: unknown[]) => Promise<unknown>>();
const saveShowcaseItem = vi.fn<(...args: unknown[]) => Promise<unknown>>();
const createKarya = vi.fn<(...args: unknown[]) => Promise<unknown>>();
const deleteKarya = vi.fn<(...args: unknown[]) => Promise<unknown>>();
const refresh = vi.fn();
const notify = vi.fn();
let confirmAnswer = true;

vi.mock("@/app/actions/showcase", () => ({
  syncShowcase: (...a: unknown[]) => syncShowcase(...a),
  setShowcaseStatus: (...a: unknown[]) => setShowcaseStatus(...a),
  saveShowcaseItem: (...a: unknown[]) => saveShowcaseItem(...a),
  createKarya: (...a: unknown[]) => createKarya(...a),
  deleteKarya: (...a: unknown[]) => deleteKarya(...a),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
vi.mock("@/components/ui/feedback", () => ({ useFeedback: () => ({ confirm: async () => confirmAnswer, notify, prompt: async () => null }) }));

import ShowcaseAdmin from "../src/app/(portal)/admin/showcase/showcase-admin";

const item = (id: string, over: Record<string, unknown> = {}) => ({
  id, kind: "project", source: "github_repo", status: "pending", repo_name: `repo-${id}`, repo_url: `https://github.com/MuaraAI/repo-${id}`, gh_description: "d", gh_topics: ["ai"],
  gh_homepage: null, gh_language: "Go", gh_stars: 4, gh_pushed_at: null, gh_missing: false, gh_synced_at: null, title: null, description: null, link_url: null, image_url: null,
  creator_name: null, featured: false, sort_order: 0, ...over,
}) as never;

beforeEach(() => {
  for (const mock of [syncShowcase, setShowcaseStatus, saveShowcaseItem, createKarya, deleteKarya]) mock.mockReset().mockResolvedValue({ success: true });
  syncShowcase.mockResolvedValue({ success: true, inserted: 1, updated: 2, missing: 0 });
  refresh.mockClear();
  notify.mockClear();
  confirmAnswer = true;
});

describe("showcase admin", () => {
  it("lists repos and karya in separate tabs with their counts", () => {
    render(<ShowcaseAdmin initialItems={[item("a"), item("b"), item("k", { kind: "karya", source: "manual", repo_name: null, title: "Poster", link_url: "https://b.net/p" })]} />);
    expect(screen.getByRole("tab", { name: "Repo (2)" })).toBeTruthy();
    expect(screen.getByRole("tab", { name: "Karya (1)" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "repo-a" })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Poster" })).toBeNull();
    fireEvent.click(screen.getByRole("tab", { name: "Karya (1)" }));
    expect(screen.getByRole("heading", { name: "Poster" })).toBeTruthy();
  });

  it("approves and hides an item, and refreshes the page data", async () => {
    render(<ShowcaseAdmin initialItems={[item("a")]} />);
    fireEvent.click(screen.getByRole("button", { name: "Setujui" }));
    await waitFor(() => expect(setShowcaseStatus).toHaveBeenCalledWith("a", "published"));
    await waitFor(() => expect(refresh).toHaveBeenCalled());
    fireEvent.click(screen.getByRole("button", { name: "Sembunyikan" }));
    await waitFor(() => expect(setShowcaseStatus).toHaveBeenCalledWith("a", "hidden"));
  });

  it("only offers the actions that make sense for the current status", () => {
    render(<ShowcaseAdmin initialItems={[item("a", { status: "published" })]} />);
    expect(screen.queryByRole("button", { name: "Setujui" })).toBeNull();
    expect(screen.getByRole("button", { name: "Sembunyikan" })).toBeTruthy();
  });

  it("flags a repo that GitHub no longer has", () => {
    render(<ShowcaseAdmin initialItems={[item("a", { gh_missing: true })]} />);
    expect(screen.getByText(/Tidak ada lagi di GitHub/)).toBeTruthy();
  });

  it("pulls from GitHub and says how many repos are new", async () => {
    render(<ShowcaseAdmin initialItems={[]} />);
    fireEvent.click(screen.getByRole("button", { name: /Perbarui dari GitHub/ }));
    await waitFor(() => expect(syncShowcase).toHaveBeenCalled());
    await waitFor(() => expect(notify).toHaveBeenCalledWith(expect.objectContaining({ tone: "success", message: expect.stringContaining("1 repo baru") })));
  });

  it("saves an edited title and description as the admin's override", async () => {
    render(<ShowcaseAdmin initialItems={[item("a")]} />);
    fireEvent.click(screen.getByRole("button", { name: "Sunting" }));
    fireEvent.change(screen.getByLabelText(/^Judul/), { target: { value: "Nama bagus" } });
    fireEvent.change(screen.getByLabelText(/^Deskripsi/), { target: { value: "Penjelasan" } });
    fireEvent.click(screen.getByRole("button", { name: "Simpan" }));
    await waitFor(() => expect(saveShowcaseItem).toHaveBeenCalledWith("a", expect.objectContaining({ title: "Nama bagus", description: "Penjelasan", sort_order: 0 })));
  });

  it("adds a karya, which then waits for approval, and deletes one only after confirmation", async () => {
    render(<ShowcaseAdmin initialItems={[item("k", { kind: "karya", source: "manual", repo_name: null, title: "Poster", link_url: "https://b.net/p" })]} />);
    fireEvent.click(screen.getByRole("tab", { name: /Karya/ }));
    const form = screen.getByText("Tambah karya").closest("div")!;
    fireEvent.change(within(form).getByLabelText(/^Judul/), { target: { value: "Video promo" } });
    fireEvent.change(within(form).getByLabelText(/^Tautan karya/), { target: { value: "https://youtu.be/x" } });
    fireEvent.click(within(form).getByRole("button", { name: "Tambah" }));
    await waitFor(() => expect(createKarya).toHaveBeenCalledWith(expect.objectContaining({ title: "Video promo", link_url: "https://youtu.be/x" })));

    confirmAnswer = false;
    fireEvent.click(screen.getByRole("button", { name: "Hapus" }));
    await waitFor(() => expect(deleteKarya).not.toHaveBeenCalled());
    confirmAnswer = true;
    fireEvent.click(screen.getByRole("button", { name: "Hapus" }));
    await waitFor(() => expect(deleteKarya).toHaveBeenCalledWith("k"));
  });

  it("never offers delete for a repo", () => {
    render(<ShowcaseAdmin initialItems={[item("a")]} />);
    expect(screen.queryByRole("button", { name: "Hapus" })).toBeNull();
  });
});
