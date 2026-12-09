/**
 * Minimal fixed-window rate limiter, in memory.
 *
 * PER INSTANCE: on serverless each warm instance keeps its own counters, so the
 * effective global limit is `limit × instances`. Good enough to stop a single
 * client hammering an endpoint; swap for a shared store (Redis/KV) if abuse
 * across instances becomes a concern.
 */
type Bucket = { count: number; resetAt: number };

const globalStore = globalThis as unknown as { __hbRateLimit?: Map<string, Bucket> };
const buckets: Map<string, Bucket> = (globalStore.__hbRateLimit ??= new Map());

export function rateLimit(key: string, limit: number, windowMs: number): { ok: boolean; retryAfterSec: number } {
  const now = Date.now();

  // Opportunistic cleanup so the map cannot grow without bound.
  if (buckets.size > 10_000) {
    for (const [k, b] of buckets) if (b.resetAt <= now) buckets.delete(k);
  }

  const bucket = buckets.get(key);
  if (!bucket || bucket.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return { ok: true, retryAfterSec: 0 };
  }
  if (bucket.count >= limit) {
    return { ok: false, retryAfterSec: Math.ceil((bucket.resetAt - now) / 1000) };
  }
  bucket.count += 1;
  return { ok: true, retryAfterSec: 0 };
}
