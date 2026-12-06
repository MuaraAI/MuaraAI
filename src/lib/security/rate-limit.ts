/**
 * Small fixed-window limiter for abuse-prone server actions.
 *
 * Scope: one process (one Vercel lambda instance). It is a brake, not a wall: it stops
 * accidental loops and casual spam; a determined attacker spread over many instances is
 * only slowed. A durable limit needs a shared store (Upstash/Redis or a Postgres table).
 * Kept dependency-free on purpose so it can run in every runtime we deploy to.
 */

interface Bucket {
  count: number;
  resetAt: number;
}

export interface RateLimitOptions {
  /** Allowed hits per window. */
  limit: number;
  /** Window length in milliseconds. */
  windowMs: number;
}

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

const buckets = new Map<string, Bucket>();
/** Above this many tracked keys the map is pruned so a flood cannot grow it without bound. */
const MAX_KEYS = 10_000;

function prune(now: number): void {
  for (const [key, bucket] of buckets) {
    if (bucket.resetAt <= now) buckets.delete(key);
  }
}

/** Records one hit for `key` and reports whether it is allowed. */
export function hitRateLimit(key: string, options: RateLimitOptions, now: number = Date.now()): RateLimitResult {
  const { limit, windowMs } = options;
  if (limit <= 0 || windowMs <= 0) return { allowed: false, remaining: 0, retryAfterSeconds: Math.ceil(windowMs / 1000) };

  if (buckets.size >= MAX_KEYS) prune(now);

  const existing = buckets.get(key);
  if (!existing || existing.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return { allowed: true, remaining: limit - 1, retryAfterSeconds: 0 };
  }

  if (existing.count >= limit) {
    return { allowed: false, remaining: 0, retryAfterSeconds: Math.max(1, Math.ceil((existing.resetAt - now) / 1000)) };
  }

  existing.count += 1;
  return { allowed: true, remaining: limit - existing.count, retryAfterSeconds: 0 };
}

/** Test helper: clear one key, or everything when called with no argument. */
export function resetRateLimit(key?: string): void {
  if (key === undefined) buckets.clear();
  else buckets.delete(key);
}
