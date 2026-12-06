/**
 * Absolute origin used for OAuth redirects.
 *
 * Building it from the request keeps previews working, but it trusts the Host header on a
 * deployment that does not pin it. When NEXT_PUBLIC_SITE_URL is set, that fixed value wins.
 */
export function siteOrigin(requestUrl: URL): string {
  const configured = process.env.NEXT_PUBLIC_SITE_URL?.trim().replace(/\/+$/, "");
  return configured && /^https?:\/\/[^/]+$/.test(configured) ? configured : requestUrl.origin;
}
