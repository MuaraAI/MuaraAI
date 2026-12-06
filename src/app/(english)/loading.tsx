import React from "react";
import { LoadingShell } from "@/components/ui/skeleton";

/** Route-level fallback for the English site (same dynamic-auth shell as the public site). */
export default function EnglishLoading() {
  return <LoadingShell label="Loading page…" cards={6} />;
}
