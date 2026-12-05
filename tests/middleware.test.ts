import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { middleware } from "@/middleware";
import { COOKIE_NAME, signSessionToken } from "@/lib/session-token";

describe("middleware defense-in-depth protection", () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    process.env = { ...originalEnv };
    vi.stubEnv("NODE_ENV", "test");
    process.env.SESSION_SECRET = "middleware-test-secret-key";
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    process.env = { ...originalEnv };
  });

  it("blocks unauthenticated requests to private API routes with 401", async () => {
    for (const path of [
      "/api/dashboard",
      "/api/students",
      "/api/lessons",
      "/api/makeups",
      "/api/payments",
      "/api/push/subs",
    ]) {
      const req = new NextRequest(`http://localhost:3000${path}`);
      const res = await middleware(req);
      expect(res.status, `expected 401 for ${path}`).toBe(401);
    }
  });

  it("allows authenticated requests to private API routes", async () => {
    const token = await signSessionToken({
      name: "Professor",
      role: "professor",
    });
    const req = new NextRequest("http://localhost:3000/api/students", {
      headers: { cookie: `${COOKIE_NAME}=${token}` },
    });
    const res = await middleware(req);
    expect(res.status).toBe(200);
  });

  it("rejects forged cookies on private API routes", async () => {
    const req = new NextRequest("http://localhost:3000/api/students", {
      headers: { cookie: `${COOKIE_NAME}=invalid.jwt.token` },
    });
    const res = await middleware(req);
    expect(res.status).toBe(401);
  });

  it("redirects unauthenticated page visits to /login", async () => {
    const req = new NextRequest("http://localhost:3000/alunos");
    const res = await middleware(req);
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe("http://localhost:3000/login");
  });

  it("redirects authenticated users away from /login to /", async () => {
    const token = await signSessionToken({
      name: "Professor",
      role: "professor",
    });
    const req = new NextRequest("http://localhost:3000/login", {
      headers: { cookie: `${COOKIE_NAME}=${token}` },
    });
    const res = await middleware(req);
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe("http://localhost:3000/");
  });

  it("allows public auth and cron routes without session cookie", async () => {
    for (const path of [
      "/login",
      "/api/auth/login",
      "/api/auth/logout",
      "/api/cron/reminders",
    ]) {
      const req = new NextRequest(`http://localhost:3000${path}`);
      const res = await middleware(req);
      expect(res.status, `expected passthrough for ${path}`).toBe(200);
    }
  });
});
