import React from "react";
import { LoadingShell } from "@/components/ui/skeleton";

/**
 * Route-level fallback for the public site. Because `(public)/layout.tsx` calls
 * `getSessionUser()` before rendering, every page here is dynamic and waits on
 * auth + Supabase; this skeleton is what the visitor sees during that wait
 * instead of a frozen previous screen.
 */
export default function PublicLoading() {
  return <LoadingShell label="Memuat halaman…" cards={6} />;
}
