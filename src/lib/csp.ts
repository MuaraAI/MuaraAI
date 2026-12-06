/**
 * Content-Security-Policy with a per-request nonce.
 *
 * Next.js reads the policy from the request headers set in the middleware and stamps the nonce on
 * its own inline bootstrap scripts; any inline script we write (the JSON-LD block) must carry it too.
 * `style-src 'unsafe-inline'` stays because React/motion set inline styles, which cannot carry a nonce.
 */

export const NONCE_HEADER = "x-nonce";
export const CSP_HEADER = "Content-Security-Policy";

export function createNonce(): string {
  // btoa is available in the edge runtime; the value only has to be unique per response.
  return btoa(crypto.randomUUID());
}

export function buildCsp(nonce: string, development: boolean): string {
  const script = development
    ? `'self' 'nonce-${nonce}' 'strict-dynamic' 'unsafe-eval'`
    : `'self' 'nonce-${nonce}' 'strict-dynamic'`;
  const connect = development
    ? "'self' https://*.supabase.co wss://*.supabase.co ws: http://localhost:*"
    : "'self' https://*.supabase.co wss://*.supabase.co";

  return [
    "default-src 'self'",
    `script-src ${script}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https://avatars.githubusercontent.com https://github.com https://raw.githubusercontent.com https://*.supabase.co",
    "font-src 'self'",
    `connect-src ${connect}`,
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "object-src 'none'",
  ].join("; ");
}
