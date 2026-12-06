import React from "react";
import { LoadingShell } from "@/components/ui/skeleton";

/**
 * Route-level fallback for the member & maintainer portal. The sidebar/topbar
 * live in `(portal)/layout.tsx` and stay mounted; only the content column swaps
 * to this skeleton while the page's data resolves.
 */
export default function PortalLoading() {
  return <LoadingShell label="Memuat data…" cards={4} />;
}
