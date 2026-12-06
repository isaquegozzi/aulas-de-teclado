import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import bcrypt from "bcryptjs";
import { NextRequest } from "next/server";
import {
  COOKIE_NAME,
  getSessionSecret,
  signSessionToken,
  verifySessionToken,
} from "@/lib/session-token";
import {
  createRateLimiter,
  getClientIp,
  loginRateLimiter,
} from "@/lib/rate-limit";
import { POST as loginPost } from "@/app/api/auth/login/route";
import { POST as logoutPost } from "@/app/api/auth/logout/route";

describe("session token & SESSION_SECRET hardening", () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    process.env = { ...originalEnv };
    vi.stubEnv("NODE_ENV", "test");
    process.env.SESSION_SECRET = "test-strong-secret-key-for-unit-tests";
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    process.env = { ...originalEnv };
  });

  it("signs and verifies a valid professor session token", async () => {
    const token = await signSessionToken({
      name: "Professor",
      role: "professor",
    });
    const session = await verifySessionToken(token);
    expect(session).toEqual({ name: "Professor", role: "professor" });
  });

  it("rejects tampered or differently signed tokens", async () => {
    const token = await signSessionToken({
      name: "Professor",
      role: "professor",
    });

    expect(await verifySessionToken(`${token}tampered`)).toBeNull();

    process.env.SESSION_SECRET = "a-completely-different-secret-key";
    expect(await verifySessionToken(token)).toBeNull();
  });

  it("fails closed in production when SESSION_SECRET is missing or weak", async () => {
    vi.stubEnv("NODE_ENV", "production");

    delete process.env.SESSION_SECRET;
    expect(() => getSessionSecret()).toThrow(/SESSION_SECRET/);

    process.env.SESSION_SECRET = "   ";
    expect(() => getSessionSecret()).toThrow(/SESSION_SECRET/);

    process.env.SESSION_SECRET = "dev-secret";
    expect(() => getSessionSecret()).toThrow(/SESSION_SECRET/);

    process.env.SESSION_SECRET = "gerar-comprida-e-aleatoria";
    expect(() => getSessionSecret()).toThrow(/SESSION_SECRET/);

    process.env.SESSION_SECRET = "gerar-comprida-e-aleatoria-com-32-chars-min";
    expect(() => getSessionSecret()).toThrow(/SESSION_SECRET/);

    process.env.SESSION_SECRET = "a".repeat(31);
    expect(() => getSessionSecret()).toThrow(/SESSION_SECRET/);

    process.env.SESSION_SECRET = "short-prod-secret-under-32";
    expect(() => getSessionSecret()).toThrow(/SESSION_SECRET/);

    process.env.SESSION_SECRET =
      "dev-only-insecure-session-secret-do-not-use-in-production";
    expect(() => getSessionSecret()).toThrow(/SESSION_SECRET/);

    delete process.env.SESSION_SECRET;
    expect(await verifySessionToken("eyJhbGciOiJIUzI1NiJ9.e30.sig")).toBeNull();
  });

  it("accepts a strong SESSION_SECRET (>= 32 chars) in production", async () => {
    vi.stubEnv("NODE_ENV", "production");
    process.env.SESSION_SECRET = "prod-random-secret-key-with-high-entropy";

    const token = await signSessionToken({
      name: "Professor",
      role: "professor",
    });
    expect(await verifySessionToken(token)).toEqual({
      name: "Professor",
      role: "professor",
    });

    // Exact 32-char boundary is accepted
    process.env.SESSION_SECRET = "x9K2mP7qR4sT8vW1yZ3bC6dF0gH5jL9n";
    expect(process.env.SESSION_SECRET.length).toBe(32);
    expect(() => getSessionSecret()).not.toThrow();
  });
});

describe("login rate limiter", () => {
  it("blocks after maxAttempts failures and resets after window expires", () => {
    let currentTime = 1_000_000;
    const limiter = createRateLimiter({
      maxAttempts: 3,
      windowMs: 60_000,
      now: () => currentTime,
    });

    expect(limiter.check("1.2.3.4").allowed).toBe(true);
    limiter.recordFailure("1.2.3.4");
    limiter.recordFailure("1.2.3.4");
    expect(limiter.check("1.2.3.4").remaining).toBe(1);

    limiter.recordFailure("1.2.3.4");
    const blocked = limiter.check("1.2.3.4");
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSeconds).toBe(60);

    // Other IPs remain unaffected
    expect(limiter.check("5.6.7.8").allowed).toBe(true);

    // Advance past window
    currentTime += 61_000;
    expect(limiter.check("1.2.3.4").allowed).toBe(true);
  });

  it("enforces bounded capacity with LRU eviction under an IP flood", () => {
    const currentTime = 1_000_000;
    const limiter = createRateLimiter({
      maxAttempts: 3,
      windowMs: 15 * 60_000,
      maxEntries: 20,
      now: () => currentTime,
    });

    // Block one hot IP first
    limiter.recordFailure("198.51.100.1");
    limiter.recordFailure("198.51.100.1");
    limiter.recordFailure("198.51.100.1");
    expect(limiter.check("198.51.100.1").allowed).toBe(false);

    // Flood with 200 distinct unexpired IPs; keep checking the hot attacker IP
    for (let i = 0; i < 200; i += 1) {
      limiter.recordFailure(`203.0.113.${i}`);
      expect(limiter.size()).toBeLessThanOrEqual(20);
      if (i % 10 === 0) {
        // Active attacker stays hot in LRU and remains blocked
        expect(limiter.check("198.51.100.1").allowed).toBe(false);
      }
    }

    expect(limiter.size()).toBe(20);
    // Oldest idle flood entries were evicted
    expect(limiter.check("203.0.113.0").remaining).toBe(3);
  });

  it("ignores spoofable proxy headers by default and resists X-Forwarded-For spoofing", () => {
    const originalEnv = { ...process.env };
    try {
      delete process.env.TRUST_PROXY_HOPS;
      delete process.env.TRUSTED_PROXY_HEADER;
      delete process.env.VERCEL;

      // Without trusted proxy configuration, X-Forwarded-For and X-Real-IP are not trusted
      expect(
        getClientIp(new Headers({ "x-forwarded-for": "203.0.113.10, 10.0.0.1" }))
      ).toBe("unknown");
      expect(getClientIp(new Headers({ "x-real-ip": "198.51.100.7" }))).toBe(
        "unknown"
      );
      expect(getClientIp(new Headers())).toBe("unknown");
      expect(
        getClientIp(
          new Headers({ "x-forwarded-for": "1.2.3.4" }),
          { directIp: "198.51.100.7" }
        )
      ).toBe("198.51.100.7");

      // With 1 trusted reverse proxy, uses rightmost IP (ignores attacker-prepended leftmost IPs)
      expect(
        getClientIp(
          new Headers({
            "x-forwarded-for": "1.1.1.1, 2.2.2.2, 198.51.100.42",
          }),
          { trustedProxyHops: 1 }
        )
      ).toBe("198.51.100.42");

      // With 2 trusted hops (CDN -> Nginx -> App), selects 2nd from right
      expect(
        getClientIp(
          new Headers({
            "x-forwarded-for": "1.1.1.1, 198.51.100.42, 10.0.0.5",
          }),
          { trustedProxyHops: 2 }
        )
      ).toBe("198.51.100.42");

      // Rejects invalid/non-IP header garbage and NEVER falls back to spoofable X-Real-IP under TRUST_PROXY_HOPS
      expect(
        getClientIp(
          new Headers({ "x-forwarded-for": "not-an-ip-address" }),
          { trustedProxyHops: 1 }
        )
      ).toBe("unknown");
      expect(
        getClientIp(
          new Headers({ "x-real-ip": "198.51.100.7" }),
          { trustedProxyHops: 1 }
        )
      ).toBe("unknown");
      expect(
        getClientIp(
          new Headers({
            "x-forwarded-for": "garbage",
            "x-real-ip": "198.51.100.7",
          }),
          { trustedProxyHops: 1, directIp: "203.0.113.5" }
        )
      ).toBe("203.0.113.5");

      // Explicit platform header takes precedence over spoofable X-Forwarded-For (including explicit x-real-ip)
      expect(
        getClientIp(
          new Headers({
            "x-forwarded-for": "1.2.3.4",
            "cf-connecting-ip": "203.0.113.77",
          }),
          { trustedIpHeader: "cf-connecting-ip" }
        )
      ).toBe("203.0.113.77");
      expect(
        getClientIp(
          new Headers({ "x-real-ip": "198.51.100.7" }),
          { trustedIpHeader: "x-real-ip" }
        )
      ).toBe("198.51.100.7");

      // On Vercel edge, prefers x-vercel-forwarded-for over spoofed x-forwarded-for
      process.env.VERCEL = "1";
      expect(
        getClientIp(
          new Headers({
            "x-forwarded-for": "1.2.3.4, 198.51.100.99",
            "x-vercel-forwarded-for": "198.51.100.99",
          })
        )
      ).toBe("198.51.100.99");
    } finally {
      process.env = originalEnv;
    }
  });
});

describe("POST /api/auth/login and /api/auth/logout", () => {
  const originalEnv = { ...process.env };
  let validHash = "";

  beforeEach(async () => {
    process.env = { ...originalEnv };
    vi.stubEnv("NODE_ENV", "test");
    process.env.SESSION_SECRET = "test-login-session-secret";
    validHash = await bcrypt.hash("correta-123", 4);
    process.env.ADMIN_PASSWORD_HASH = validHash;
    loginRateLimiter.clear();
  });

  afterEach(() => {
    loginRateLimiter.clear();
    vi.unstubAllEnvs();
    process.env = { ...originalEnv };
  });

  function makeLoginRequest(body: unknown, ip = "192.0.2.1") {
    return new NextRequest("http://localhost:3000/api/auth/login", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-forwarded-for": ip,
      },
      body: typeof body === "string" ? body : JSON.stringify(body),
    });
  }

  it("returns 400 on malformed JSON body", async () => {
    const res = await loginPost(makeLoginRequest("{invalid"));
    expect(res.status).toBe(400);
  });

  it("returns 500 when ADMIN_PASSWORD_HASH is missing", async () => {
    delete process.env.ADMIN_PASSWORD_HASH;
    const res = await loginPost(makeLoginRequest({ password: "correta-123" }));
    expect(res.status).toBe(500);
  });

  it("authenticates valid password, sets httpOnly cookie, and resets limiter", async () => {
    // 2 failed attempts first
    const bad1 = await loginPost(makeLoginRequest({ password: "errada" }));
    expect(bad1.status).toBe(401);
    const bad2 = await loginPost(makeLoginRequest({ password: "errada" }));
    expect(bad2.status).toBe(401);

    // Then valid password
    const ok = await loginPost(makeLoginRequest({ password: "correta-123" }));
    expect(ok.status).toBe(200);
    const cookie = ok.cookies.get(COOKIE_NAME);
    expect(cookie?.value).toBeTruthy();
    expect(cookie?.httpOnly).toBe(true);
    expect(cookie?.sameSite).toBe("lax");

    // Rate limit should be cleared after success
    expect(loginRateLimiter.check("unknown").remaining).toBe(5);
  });

  it("cannot bypass login rate limit by rotating X-Forwarded-For headers", async () => {
    delete process.env.TRUST_PROXY_HOPS;
    delete process.env.TRUSTED_PROXY_HEADER;
    delete process.env.VERCEL;

    for (let i = 1; i <= 5; i += 1) {
      const res = await loginPost(
        makeLoginRequest({ password: "wrong" }, `203.0.113.${i}`)
      );
      expect(res.status).toBe(401);
    }

    const blocked = await loginPost(
      makeLoginRequest({ password: "correta-123" }, "203.0.113.99")
    );
    expect(blocked.status).toBe(429);
  });

  it("rate limits brute-force login attempts with 429 and Retry-After behind a trusted proxy", async () => {
    process.env.TRUST_PROXY_HOPS = "1";

    for (let i = 0; i < 5; i += 1) {
      // Attacker rotates leftmost spoofed IP while real peer IP stays 198.51.100.42
      const res = await loginPost(
        makeLoginRequest(
          { password: "wrong" },
          `192.0.2.${i + 1}, 198.51.100.42`
        )
      );
      expect(res.status).toBe(401);
    }

    const blocked = await loginPost(
      makeLoginRequest({ password: "correta-123" }, "192.0.2.99, 198.51.100.42")
    );
    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers.get("retry-after"))).toBeGreaterThan(0);

    // Different legitimate client IP is unaffected
    const otherClient = await loginPost(
      makeLoginRequest({ password: "correta-123" }, "203.0.113.25")
    );
    expect(otherClient.status).toBe(200);
  });

  it("fails closed with 500 in production if SESSION_SECRET is unset", async () => {
    vi.stubEnv("NODE_ENV", "production");
    delete process.env.SESSION_SECRET;

    const res = await loginPost(
      makeLoginRequest({ password: "correta-123" }, "203.0.113.55")
    );
    expect(res.status).toBe(500);
    expect(res.cookies.get(COOKIE_NAME)).toBeUndefined();
  });

  it("clears the auth cookie on logout", async () => {
    const res = await logoutPost();
    expect(res.status).toBe(200);
    const cookie = res.cookies.get(COOKIE_NAME);
    expect(cookie?.value).toBe("");
    expect(cookie?.maxAge).toBe(0);
  });
});
