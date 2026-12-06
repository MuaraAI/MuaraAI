import React from "react";

/**
 * Skeleton primitives for route-level loading states.
 *
 * Everything here is purely decorative (aria-hidden); the *container* is the only
 * thing that talks to assistive tech, via role="status" + aria-busy. Pulse is
 * gated behind `motion-safe:` so a `prefers-reduced-motion` user gets a calm,
 * static block instead of a flashing one. Colors come from the theme tokens so
 * the placeholder never drifts from the real surface it sits on.
 */

/** A single shimmering block. Decorative only — never the accessible label. */
export function Skeleton({ className = "" }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={`border border-stroke bg-surface-active motion-safe:animate-pulse ${className}`}
    />
  );
}

/** Lines of fake text, widths staggered so it reads as prose instead of bars. */
export function SkeletonText({ lines = 3, className = "" }: { lines?: number; className?: string }) {
  const widths = ["w-full", "w-11/12", "w-9/12", "w-10/12", "w-8/12"];
  return (
    <div aria-hidden="true" className={`space-y-2.5 ${className}`}>
      {Array.from({ length: lines }).map((_, i) => (
        <div
          key={i}
          className={`h-3.5 border border-stroke bg-surface-active motion-safe:animate-pulse ${widths[i % widths.length]}`}
        />
      ))}
    </div>
  );
}

/**
 * Generic page loading shell used by the route-group `loading.tsx` files.
 * Renders a page-header placeholder plus a responsive card grid so the layout
 * does not jump when the real content arrives. It mirrors Section/PageHeader
 * spacing (max-w-[100rem], px-4 sm:px-6 lg:px-8) on purpose.
 */
export function LoadingShell({
  label = "Memuat…",
  cards = 6,
  showHeader = true,
}: {
  label?: string;
  cards?: number;
  showHeader?: boolean;
}) {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-live="polite"
      className="mx-auto w-full max-w-[100rem] px-4 py-12 sm:px-6 sm:py-16 lg:px-8"
    >
      <span className="sr-only">{label}</span>

      {showHeader && (
        <div className="mb-10 border-b-2 border-dashed border-stroke pb-8">
          <div className="mb-4 h-3 w-28 bg-surface-active motion-safe:animate-pulse" aria-hidden="true" />
          <div className="h-9 w-3/4 max-w-xl bg-surface-active motion-safe:animate-pulse" aria-hidden="true" />
          <div className="mt-4 max-w-2xl">
            <SkeletonText lines={2} />
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: cards }).map((_, i) => (
          <div key={i} className="px-frame bg-surface p-5 [--px-line:#CFE2EE]" aria-hidden="true">
            <div className="h-40 w-full bg-surface-active motion-safe:animate-pulse sm:h-44" />
            <div className="mt-4 h-4 w-2/3 bg-surface-active motion-safe:animate-pulse" />
            <div className="mt-3">
              <SkeletonText lines={2} />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
