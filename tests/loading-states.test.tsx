import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import React from "react";
import { LoadingShell, Skeleton, SkeletonText } from "../src/components/ui/skeleton";

describe("route loading skeletons", () => {
  it("exposes a single live status region and hides decorative blocks", () => {
    const { container } = render(<LoadingShell label="Memuat halaman…" cards={3} />);
    const status = screen.getByRole("status");
    expect(status.getAttribute("aria-busy")).toBe("true");
    expect(status.textContent).toContain("Memuat halaman…");

    // Only the accessible label is in the tree for assistive tech: every skeleton
    // block is aria-hidden, so screen readers don't announce a wall of divs.
    expect(container.querySelectorAll('[aria-hidden="true"]').length).toBeGreaterThan(0);
  });

  it("localizes the English label", () => {
    render(<LoadingShell label="Loading page…" showHeader={false} cards={1} />);
    expect(screen.getByRole("status").textContent).toContain("Loading page…");
  });

  it("renders the requested number of placeholder cards", () => {
    const { container } = render(<LoadingShell cards={5} showHeader={false} />);
    // Each card is a px-frame block.
    expect(container.querySelectorAll(".px-frame").length).toBe(5);
  });

  it("keeps Skeleton and SkeletonText decorative", () => {
    const { container } = render(
      <div>
        <Skeleton className="h-4 w-10" />
        <SkeletonText lines={2} />
      </div>,
    );
    expect(container.querySelectorAll('[aria-hidden="true"]').length).toBeGreaterThanOrEqual(2);
  });
});
