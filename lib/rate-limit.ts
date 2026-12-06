import { normalizeIp } from "@/lib/ip";

export const DEFAULT_MAX_RATE_LIMIT_ENTRIES = 1000;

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

export type ClientIpOptions = {
  /**
   * Number of trusted reverse proxies appending to X-Forwarded-For.
   * Defaults to TRUST_PROXY_HOPS env var (or 0 when unset).
   * When 0 and no trusted platform header is configured, X-Forwarded-For and
   * X-Real-IP are NOT trusted (prevents header spoofing).
   */
  trustedProxyHops?: number;
  /**
   * Explicit proxy/CDN header name that the trusted edge overwrites
   * (e.g. "x-vercel-forwarded-for", "cf-connecting-ip", "x-real-ip").
   * Defaults to TRUSTED_PROXY_HEADER env var.
   */
  trustedIpHeader?: string;
  /**
   * Optional direct peer IP from the server/framework (e.g. NextRequest.ip).
   */
  directIp?: string | null;
};

type Entry = {
  count: number;
  resetAt: number;
};

export function createRateLimiter(options: RateLimitOptions) {
  const maxAttempts = options.maxAttempts;
  const windowMs = options.windowMs;
  const maxEntries = Math.max(
    1,
    Math.floor(options.maxEntries ?? DEFAULT_MAX_RATE_LIMIT_ENTRIES)
  );
  const now = options.now ?? (() => Date.now());
  const store = new Map<string, Entry>();

  function pruneExpired(currentTime: number) {
    for (const [key, entry] of store.entries()) {
      if (entry.resetAt <= currentTime) {
        store.delete(key);
      }
    }
  }

  function evictToCapacity(currentTime: number, targetSize: number) {
    if (store.size <= targetSize) return;
    pruneExpired(currentTime);
    while (store.size > targetSize) {
      const oldestKey = store.keys().next().value;
      if (oldestKey === undefined) break;
      store.delete(oldestKey);
    }
  }

  function touch(key: string, entry: Entry) {
    store.delete(key);
    store.set(key, entry);
  }

  function check(key: string): RateLimitCheck {
    const currentTime = now();
    const entry = store.get(key);
    if (!entry || entry.resetAt <= currentTime) {
      if (entry) store.delete(key);
      return { allowed: true, remaining: maxAttempts, retryAfterSeconds: 0 };
    }

    // Keep actively checked entries hot in LRU order
    touch(key, entry);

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
    const existing = store.get(key);

    if (existing) {
      const nextEntry: Entry =
        existing.resetAt <= currentTime
          ? { count: 1, resetAt: currentTime + windowMs }
          : { count: existing.count + 1, resetAt: existing.resetAt };
      touch(key, nextEntry);
    } else {
      evictToCapacity(currentTime, maxEntries - 1);
      store.set(key, { count: 1, resetAt: currentTime + windowMs });
    }

    return check(key);
  }

  function reset(key: string) {
    store.delete(key);
  }

  function clear() {
    store.clear();
  }

  function size() {
    return store.size;
  }

  return { check, recordFailure, reset, clear, size };
}

function parseNonNegativeInt(raw: string | undefined): number {
  if (!raw) return 0;
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) return 0;
  const n = Number.parseInt(trimmed, 10);
  return Number.isSafeInteger(n) && n >= 0 ? n : 0;
}

function extractIpFromHeaderList(
  headerValue: string | null,
  hopsFromRight: number
): string | null {
  if (!headerValue) return null;
  const parts = headerValue
    .split(",")
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
  if (parts.length === 0) return null;

  const hops = Math.max(1, hopsFromRight);
  const index = Math.max(0, parts.length - hops);
  return normalizeIp(parts[index]);
}

export function getClientIp(
  headers: Pick<Headers, "get">,
  options?: ClientIpOptions
): string {
  const configuredHeader = (
    options?.trustedIpHeader ??
    process.env.TRUSTED_PROXY_HEADER ??
    ""
  )
    .trim()
    .toLowerCase();

  const trustedProxyHops =
    options?.trustedProxyHops !== undefined
      ? Math.max(0, Math.floor(options.trustedProxyHops))
      : parseNonNegativeInt(process.env.TRUST_PROXY_HOPS);

  if (configuredHeader) {
    const ip = extractIpFromHeaderList(
      headers.get(configuredHeader),
      Math.max(1, trustedProxyHops)
    );
    if (ip) return ip;
  }

  const isVercelEdge =
    options?.trustedProxyHops === undefined &&
    !configuredHeader &&
    process.env.VERCEL === "1";

  if (isVercelEdge) {
    const vercelIp = extractIpFromHeaderList(
      headers.get("x-vercel-forwarded-for"),
      1
    );
    if (vercelIp) return vercelIp;

    const forwardedIp = extractIpFromHeaderList(
      headers.get("x-forwarded-for"),
      1
    );
    if (forwardedIp) return forwardedIp;
  }

  if (trustedProxyHops >= 1) {
    const forwardedIp = extractIpFromHeaderList(
      headers.get("x-forwarded-for"),
      trustedProxyHops
    );
    if (forwardedIp) return forwardedIp;
  }

  if (options?.directIp) {
    const direct = normalizeIp(options.directIp);
    if (direct) return direct;
  }

  return "unknown";
}

// Proteção básica em memória por instância (em ambientes multi-instância,
// complementar com rate limiting distribuído via Redis/WAF).
export const loginRateLimiter = createRateLimiter({
  maxAttempts: 5,
  windowMs: 15 * 60 * 1000,
  maxEntries: DEFAULT_MAX_RATE_LIMIT_ENTRIES,
});
