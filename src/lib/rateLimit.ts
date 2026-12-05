// Small in-memory sliding-window limiter used for the LFG / feedback / bug write endpoints.
// Keyed by user id (or IP). Per process: on Vercel each warm instance keeps its own counts, so the
// durable per-user caps (rows created in the last hour/day) live in the database as well.

export interface RateLimiter {
  /** Records a hit and reports whether it is within the limit. */
  check(key: string, now?: number): { ok: boolean; retryAfterSeconds: number };
  reset(): void;
}

export function createRateLimiter(opts: { windowMs: number; max: number }): RateLimiter {
  const hits = new Map<string, number[]>();
  return {
    check(key, now = Date.now()) {
      const recent = (hits.get(key) || []).filter((t) => now - t < opts.windowMs);
      recent.push(now);
      hits.set(key, recent);
      if (recent.length > opts.max) {
        const oldest = recent[recent.length - opts.max - 1] ?? recent[0];
        return { ok: false, retryAfterSeconds: Math.max(1, Math.ceil((oldest + opts.windowMs - now) / 1000)) };
      }
      return { ok: true, retryAfterSeconds: 0 };
    },
    reset() {
      hits.clear();
    }
  };
}
