export type RateLimitOptions = {
  maxAttempts: number;
  windowMs: number;
  maxEntries?: number;
  now?: () => number;
};

export type RateLimitCheck = {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
};

type Entry = {
  count: number;
  resetAt: number;
};

export function createRateLimiter(options: RateLimitOptions) {
  const maxAttempts = options.maxAttempts;
  const windowMs = options.windowMs;
  const maxEntries = options.maxEntries ?? 1000;
  const now = options.now ?? (() => Date.now());
  const store = new Map<string, Entry>();

  function pruneExpired(currentTime: number) {
    for (const [key, entry] of store.entries()) {
      if (entry.resetAt <= currentTime) {
        store.delete(key);
      }
    }
  }

  function check(key: string): RateLimitCheck {
    const currentTime = now();
    const entry = store.get(key);
    if (!entry || entry.resetAt <= currentTime) {
      if (entry) store.delete(key);
      return { allowed: true, remaining: maxAttempts, retryAfterSeconds: 0 };
    }

    if (entry.count >= maxAttempts) {
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((entry.resetAt - currentTime) / 1000)
      );
      return { allowed: false, remaining: 0, retryAfterSeconds };
    }

    return {
      allowed: true,
      remaining: Math.max(0, maxAttempts - entry.count),
      retryAfterSeconds: 0,
    };
  }

  function recordFailure(key: string): RateLimitCheck {
    const currentTime = now();
    if (store.size >= maxEntries) {
      pruneExpired(currentTime);
    }

    const existing = store.get(key);
    if (!existing || existing.resetAt <= currentTime) {
      store.set(key, { count: 1, resetAt: currentTime + windowMs });
    } else {
      existing.count += 1;
    }

    return check(key);
  }

  function reset(key: string) {
    store.delete(key);
  }

  function clear() {
    store.clear();
  }

  return { check, recordFailure, reset, clear };
}

export function getClientIp(headers: Pick<Headers, "get">): string {
  const forwarded = headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }

  const realIp = headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;

  return "unknown";
}

// Proteção básica em memória por instância (em ambientes multi-instância,
// complementar com rate limiting distribuído via Redis/WAF).
export const loginRateLimiter = createRateLimiter({
  maxAttempts: 5,
  windowMs: 15 * 60 * 1000,
});
