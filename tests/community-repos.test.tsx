import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import React from "react";
import { communityContent } from "../src/lib/community-content";

const loadMock = vi.fn<(...args: unknown[]) => Promise<unknown>>();
const metaMock = vi.fn<(...args: unknown[]) => Promise<unknown>>();
vi.mock("@/lib/showcase-public", () => ({ loadPublishedShowcase: (...args: unknown[]) => loadMock(...args) }));
vi.mock("@/lib/showcase-sync", () => ({ fetchOrgRepoMeta: (...args: unknown[]) => metaMock(...args) }));

import CommunityRepos from "../src/components/showcase/community-repos";

const repo = (name: string, over: Record<string, unknown> = {}) => ({
  id: name, kind: "project", source: "github_repo", status: "published", repo_name: name, repo_url: `https://github.com/MuaraAI/${name}`, gh_description: `Deskripsi ${name}`,
  gh_topics: ["ai", "chess"], gh_homepage: null, gh_language: "Python", gh_stars: 3, gh_pushed_at: null, gh_missing: false, gh_synced_at: null, title: null, description: null,
  link_url: null, image_url: null, creator_name: null, featured: false, sort_order: 0, ...over,
});

beforeEach(() => {
  loadMock.mockReset();
  metaMock.mockReset().mockResolvedValue({ ok: true, repos: [] });
});

describe("CommunityRepos", () => {
  it("shows the approved repos with GitHub's description, topics and the admin's overrides", async () => {
    loadMock.mockResolvedValue({ ok: true, rows: [repo("chess-agent"), repo("site", { title: "Situs Muara", description: "Web utama", link_url: "https://muaraai.com" })] });
    render(await CommunityRepos({ locale: "id" }));

    expect(loadMock).toHaveBeenCalledWith("project");
    expect(screen.getByRole("heading", { name: "chess-agent" })).toBeTruthy();
    expect(screen.getByText("Deskripsi chess-agent")).toBeTruthy();
    expect(screen.getAllByText("chess")).toHaveLength(2);
    expect(screen.getByRole("heading", { name: "Situs Muara" })).toBeTruthy();
    expect(screen.getByRole("link", { name: /Buka web/ }).getAttribute("href")).toBe("https://muaraai.com");
    expect(screen.getAllByRole("link", { name: /Repositori GitHub/ })[0].getAttribute("href")).toBe("https://github.com/MuaraAI/chess-agent");
  });

  it("uses the live star count and falls back to the stored one when GitHub cannot be read", async () => {
    loadMock.mockResolvedValue({ ok: true, rows: [repo("chess-agent", { gh_stars: 3 })] });
    metaMock.mockResolvedValue({ ok: true, repos: [{ name: "chess-agent", stars: 12 }] });
    const { unmount } = render(await CommunityRepos({ locale: "id" }));
    expect(screen.getByText("12 bintang")).toBeTruthy();
    unmount();

    metaMock.mockResolvedValue({ ok: false, repos: [] });
    render(await CommunityRepos({ locale: "id" }));
    expect(screen.getByText("3 bintang")).toBeTruthy();
  });

  it("never lists a main product twice", async () => {
    const product = communityContent.products[0];
    const name = product.repo.split("/").pop()!;
    loadMock.mockResolvedValue({ ok: true, rows: [repo(name, { repo_url: product.repo }), repo("chess-agent")] });
    render(await CommunityRepos({ locale: "id" }));
    expect(screen.queryByRole("heading", { name })).toBeNull();
    expect(screen.getByRole("heading", { name: "chess-agent" })).toBeTruthy();
  });

  it("renders nothing when there is nothing approved or the list cannot be read", async () => {
    loadMock.mockResolvedValue({ ok: true, rows: [] });
    expect(await CommunityRepos({ locale: "id" })).toBeNull();
    loadMock.mockResolvedValue({ ok: false, rows: [] });
    expect(await CommunityRepos({ locale: "id" })).toBeNull();
  });

  it("speaks English for the English site", async () => {
    loadMock.mockResolvedValue({ ok: true, rows: [repo("chess-agent", { gh_stars: 1 })] });
    render(await CommunityRepos({ locale: "en" }));
    expect(screen.getByRole("heading", { name: "Community repos" })).toBeTruthy();
    expect(screen.getByText("1 star")).toBeTruthy();
  });
});
