import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import React from "react";

// No curated repos here: the products and the link to the Karya page are what this test is about.
vi.mock("@/lib/showcase-public", () => ({ loadPublishedShowcase: async () => ({ ok: true, rows: [] }) }));

import ProjectsPage from "../src/app/(public)/projects/page";

describe("Projects page", () => {
  it("shows the community's products, with live sites, and points to the Karya page for creative work", async () => {
    render(await ProjectsPage());

    const sites = screen.getAllByRole("link", { name: /Buka web/i }).map((link) => link.getAttribute("href"));
    expect(sites).toEqual(["https://mira.muaraai.com", "https://fluxcode.muaraai.com"]);
    expect(screen.getByText(/Segera hadir/)).toBeTruthy();
    expect(screen.getByRole("heading", { level: 1 })).toBeTruthy();
    expect(screen.queryByText("Repo lainnya")).toBeNull();
    expect(screen.getByRole("link", { name: /Lihat karya Creative/ }).getAttribute("href")).toBe("/karya");
    expect(screen.getByRole("link", { name: /Buka di GitHub/ }).getAttribute("href")).toBe("https://github.com/MuaraAI");
  });
});
