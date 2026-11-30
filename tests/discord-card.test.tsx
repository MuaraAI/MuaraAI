import React from "react";
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";

vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({ auth: { linkIdentity: async () => ({ error: null }) } }) }));

import DiscordCard from "../src/components/portal/discord-card";

describe("Discord card", () => {
  it("offers to connect Discord, in the member's language", () => {
    const { unmount } = render(<DiscordCard locale="id" linked={false} linkedName={null} />);
    expect(screen.getByRole("button", { name: "Hubungkan Discord" })).toBeTruthy();
    unmount();
    render(<DiscordCard locale="en" linked={false} linkedName={null} />);
    expect(screen.getByRole("button", { name: "Connect Discord" })).toBeTruthy();
  });

  it("shows the connected account instead of the button", () => {
    render(<DiscordCard locale="id" linked linkedName="Budi" />);
    expect(screen.getByText(/Terhubung sebagai Budi/)).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("explains a Discord account that already belongs to someone else", () => {
    render(<DiscordCard locale="id" linked={false} linkedName={null} flash="conflict" />);
    expect(screen.getByRole("alert").textContent).toContain("sudah terhubung ke anggota lain");
  });

  it("links the server invite safely", () => {
    render(<DiscordCard locale="en" linked linkedName={null} />);
    const link = screen.getByRole("link", { name: "Join first" });
    expect(link.getAttribute("href")).toBe("https://discord.gg/hu9JtHHxw6");
    expect(link.getAttribute("rel")).toContain("noopener");
  });
});
