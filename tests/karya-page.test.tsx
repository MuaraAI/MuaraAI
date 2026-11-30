import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import React from "react";

const loadMock = vi.fn<(...args: unknown[]) => Promise<unknown>>();
vi.mock("@/lib/showcase-public", () => ({ loadPublishedShowcase: (...args: unknown[]) => loadMock(...args) }));

import KaryaPage, { metadata as idMeta } from "../src/app/(public)/karya/page";
import EnglishKaryaPage, { metadata as enMeta } from "../src/app/(english)/en/karya/page";

const karya = (id: string, over: Record<string, unknown> = {}) => ({
  id, kind: "karya", source: "manual", status: "published", repo_name: null, repo_url: null, gh_description: null, gh_topics: [], gh_homepage: null, gh_language: null,
  gh_stars: 0, gh_pushed_at: null, gh_missing: false, gh_synced_at: null, title: `Karya ${id}`, description: `Deskripsi ${id}`, link_url: `https://behance.net/${id}`,
  image_url: null, creator_name: "Sari", featured: false, sort_order: 0, ...over,
});

beforeEach(() => loadMock.mockReset());

describe("Karya page", () => {
  it("shows only the works a maintainer published, from the Karya list and never the org's repos", async () => {
    loadMock.mockResolvedValue({ ok: true, rows: [karya("a", { image_url: "https://img.example.com/a.png" }), karya("b", { creator_name: null, description: null })] });
    render(await KaryaPage());

    expect(loadMock).toHaveBeenCalledWith("karya");
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Karya");
    expect(screen.getByRole("heading", { name: "Karya a" })).toBeTruthy();
    expect(screen.getByText("oleh Sari")).toBeTruthy();
    expect(screen.getByRole("img", { name: "Karya a" }).getAttribute("src")).toBe("https://img.example.com/a.png");
    const links = screen.getAllByRole("link", { name: /Lihat karya/ });
    expect(links.map((link) => link.getAttribute("href"))).toEqual(["https://behance.net/a", "https://behance.net/b"]);
    for (const link of links) expect(link.getAttribute("rel")).toContain("noopener");
  });

  it("skips an item without a safe link instead of rendering a dead card", async () => {
    loadMock.mockResolvedValue({ ok: true, rows: [karya("a", { link_url: "http://insecure.example.com" }), karya("b")] });
    render(await KaryaPage());
    expect(screen.queryByRole("heading", { name: "Karya a" })).toBeNull();
    expect(screen.getByRole("heading", { name: "Karya b" })).toBeTruthy();
  });

  it("sends people to the Project page and tells Creative members how to submit work", async () => {
    loadMock.mockResolvedValue({ ok: true, rows: [karya("a")] });
    render(await KaryaPage());
    expect(screen.getByRole("link", { name: /Lihat project utama/ }).getAttribute("href")).toBe("/projects");
    expect(screen.getByText(/karya-baru/)).toBeTruthy();
    expect(screen.getByRole("link", { name: /Buka di GitHub/ }).getAttribute("href")).toBe("https://github.com/MuaraAI/creative-assets");
  });

  it("says so when nothing is published yet, and when the list cannot be loaded", async () => {
    loadMock.mockResolvedValue({ ok: true, rows: [] });
    const { unmount } = render(await KaryaPage());
    expect(screen.getByText("Belum ada karya yang ditayangkan.")).toBeTruthy();
    unmount();

    loadMock.mockResolvedValue({ ok: false, rows: [] });
    render(await KaryaPage());
    expect(screen.getByRole("alert").textContent).toContain("belum bisa dimuat");
  });
});

describe("English Works page", () => {
  it("shows the same published works in English and stays on the English site", async () => {
    loadMock.mockResolvedValue({ ok: true, rows: [karya("a")] });
    const { container } = render(await EnglishKaryaPage());

    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Works");
    expect(screen.getByText("by Sari")).toBeTruthy();
    expect(screen.getByRole("link", { name: /View work/ }).getAttribute("href")).toBe("https://behance.net/a");
    expect(screen.getByRole("link", { name: /See the main projects/ }).getAttribute("href")).toBe("/en");
    expect(container.textContent).not.toMatch(/\b(Karya|Belum|oleh|Lihat|Punya|Buka)\b/);
  });

  it("explains an empty list and a failure in English", async () => {
    loadMock.mockResolvedValue({ ok: true, rows: [] });
    const { unmount } = render(await EnglishKaryaPage());
    expect(screen.getByText("No works have been published yet.")).toBeTruthy();
    unmount();

    loadMock.mockResolvedValue({ ok: false, rows: [] });
    render(await EnglishKaryaPage());
    expect(screen.getByRole("alert").textContent).toContain("cannot be loaded right now");
  });

  it("is a searchable pair with the Indonesian page", () => {
    const pair = { id: "https://muaraai.com/karya", en: "https://muaraai.com/en/karya", "x-default": "https://muaraai.com/karya" };
    expect(enMeta.alternates?.canonical).toBe("https://muaraai.com/en/karya");
    expect(enMeta.alternates?.languages).toMatchObject(pair);
    expect(idMeta.alternates?.canonical).toBe("https://muaraai.com/karya");
    expect(idMeta.alternates?.languages).toMatchObject(pair);
  });
});
