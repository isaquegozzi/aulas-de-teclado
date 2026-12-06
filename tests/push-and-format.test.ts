import https from "node:https";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const { mockPrisma, mockWebPush, mockDnsLookup } = vi.hoisted(() => ({
  mockPrisma: {
    student: {
      findUnique: vi.fn(),
    },
    pushSubscription: {
      findMany: vi.fn(),
      upsert: vi.fn(),
      deleteMany: vi.fn(),
    },
  },
  mockWebPush: {
    setVapidDetails: vi.fn(),
    sendNotification: vi.fn(),
  },
  mockDnsLookup: vi.fn(),
}));

vi.mock("node:dns/promises", () => ({
  lookup: mockDnsLookup,
}));

vi.mock("@/lib/auth", () => ({
  requireApiSession: async () => ({
    session: { name: "Professor", role: "professor" as const },
    response: null,
  }),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: mockPrisma,
}));

vi.mock("web-push", () => ({
  default: mockWebPush,
}));

import { urlBase64ToUint8Array } from "@/lib/push-client-const";
import { sendPushToSubscription } from "@/lib/push";
import {
  validatePushEndpoint,
  validatePushEndpointStatic,
} from "@/lib/push-endpoint";
import {
  isSubscriptionMatchingScope,
  resolveScopedPushEnabled,
} from "@/lib/use-push";
import { POST as unsubscribePost } from "@/app/api/push/unsubscribe/route";
import { POST as subscribePost } from "@/app/api/push/subscribe/route";
import { GET as subsGet } from "@/app/api/push/subs/route";
import {
  addDays,
  endOfDay,
  formatBRL,
  monthKey,
  parseLocalDate,
  startOfDay,
} from "@/lib/format";

describe("Web Push env config, subscribe/unsubscribe & stale cleanup", () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    process.env = { ...originalEnv };
    vi.clearAllMocks();
    // Default offline-safe DNS resolution for public test domains
    mockDnsLookup.mockResolvedValue([
      { address: "142.250.190.78", family: 4 },
    ]);
  });

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  it("reads VAPID public key from NEXT_PUBLIC_VAPID_PUBLIC_KEY without hardcoding", async () => {
    process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY = "test-public-vapid-key";
    vi.resetModules();
    const mod = await import("@/lib/push-client-const");
    expect(mod.VAPID_PUBLIC_KEY).toBe("test-public-vapid-key");

    delete process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
    vi.resetModules();
    const emptyMod = await import("@/lib/push-client-const");
    expect(emptyMod.VAPID_PUBLIC_KEY).toBe("");
  });

  it("converts base64url VAPID public keys to Uint8Array", () => {
    // "hello" in base64url is "aGVsbG8"
    const bytes = urlBase64ToUint8Array("aGVsbG8");
    expect(bytes).toBeInstanceOf(Uint8Array);
    expect(Array.from(bytes)).toEqual([104, 101, 108, 108, 111]);
  });

  it("returns 400 when /api/push/unsubscribe receives empty body or missing endpoint", async () => {
    const emptyReq = new NextRequest(
      "http://localhost:3000/api/push/unsubscribe",
      { method: "POST" }
    );
    expect((await unsubscribePost(emptyReq)).status).toBe(400);

    const noEndpointReq = new NextRequest(
      "http://localhost:3000/api/push/unsubscribe",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ endpoint: "   " }),
      }
    );
    expect((await unsubscribePost(noEndpointReq)).status).toBe(400);
  });

  it("removes subscription by endpoint on POST /api/push/unsubscribe", async () => {
    mockPrisma.pushSubscription.deleteMany.mockResolvedValue({ count: 1 });
    const req = new NextRequest("http://localhost:3000/api/push/unsubscribe", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ endpoint: "https://push.example/device-1" }),
    });

    const res = await unsubscribePost(req);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(mockPrisma.pushSubscription.deleteMany).toHaveBeenCalledWith({
      where: { endpoint: "https://push.example/device-1" },
    });
  });

  it("validates HTTPS endpoint on POST /api/push/subscribe", async () => {
    const httpReq = new NextRequest(
      "http://localhost:3000/api/push/subscribe",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          subscription: {
            endpoint: "http://insecure.example/sub",
            keys: { p256dh: "key", auth: "auth" },
          },
        }),
      }
    );
    expect((await subscribePost(httpReq)).status).toBe(400);

    mockPrisma.pushSubscription.upsert.mockResolvedValue({ id: "sub-1" });
    const validReq = new NextRequest(
      "http://localhost:3000/api/push/subscribe",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          subscription: {
            endpoint: "https://fcm.googleapis.com/fcm/send/abc",
            keys: { p256dh: "p256dh-key", auth: "auth-key" },
          },
        }),
      }
    );
    expect((await subscribePost(validReq)).status).toBe(200);
  });

  it("blocks SSRF push endpoints (non-HTTPS, localhost, trailing dots, private/loopback/metadata/IPv6/DNS rebinding)", async () => {
    const blockedEndpoints = [
      "http://fcm.googleapis.com/fcm/send/abc",
      "ftp://fcm.googleapis.com/sub",
      "https://localhost/sub",
      "https://localhost./sub",
      "https://sub.localhost/sub",
      "https://sub.localhost./sub",
      "https://service.local/sub",
      "https://metadata.google.internal/computeMetadata/v1/",
      "https://metadata/computeMetadata/v1/",
      "https://127.0.0.1/sub",
      "https://127.0.0.1./sub",
      "https://127.1/sub",
      "https://0177.0.0.1/sub",
      "https://2130706433/sub",
      "https://0x7f000001/sub",
      "https://0.0.0.0/sub",
      "https://10.0.0.1/sub",
      "https://172.16.0.1/sub",
      "https://172.31.255.255/sub",
      "https://192.168.1.1/sub",
      "https://169.254.169.254/latest/meta-data/",
      "https://100.64.0.1/sub",
      "https://[::1]/sub",
      "https://[::]/sub",
      "https://[fc00::1]/sub",
      "https://[fd12:3456:789a::1]/sub",
      "https://[fe80::1]/sub",
      "https://[::ffff:127.0.0.1]/sub",
      "https://[::ffff:7f00:1]/sub",
      "https://[::ffff:169.254.169.254]/sub",
      "https://[::127.0.0.1]/sub",
      "https://[64:ff9b::127.0.0.1]/sub",
      "https://[2002:7f00:1::1]/sub",
      "https://[2001:0:4136:e378:8000:63bf:3fff:fdd2]/sub",
      "https://[2001:db8::1]/sub",
      "https://[3fff::1]/sub",
      "https://[4000::1]/sub",
      "https://[5f00::1]/sub",
      "https://[fe00::1]/sub",
      "https://user:pass@fcm.googleapis.com/sub",
      "https://fcm.googleapis.com:8443/sub",
    ];

    for (const endpoint of blockedEndpoints) {
      expect(
        validatePushEndpointStatic(endpoint).ok,
        `expected static SSRF rejection for ${endpoint}`
      ).toBe(false);

      const req = new NextRequest("http://localhost:3000/api/push/subscribe", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          subscription: {
            endpoint,
            keys: { p256dh: "p256dh-key", auth: "auth-key" },
          },
        }),
      });
      const res = await subscribePost(req);
      expect(res.status, `expected 400 for ${endpoint}`).toBe(400);
    }

    expect(mockPrisma.pushSubscription.upsert).not.toHaveBeenCalled();

    // DNS rebinding / hostname resolving to private/loopback/metadata IP is rejected
    const privateDnsTargets = [
      [{ address: "127.0.0.1", family: 4 }],
      [{ address: "169.254.169.254", family: 4 }],
      [{ address: "::1", family: 6 }],
      [{ address: "::ffff:10.0.0.1", family: 6 }],
      [
        { address: "142.250.190.78", family: 4 },
        { address: "10.0.0.1", family: 4 },
      ],
    ];
    for (const records of privateDnsTargets) {
      const check = await validatePushEndpoint(
        "https://rebind.attacker.example/push",
        { lookup: async () => records }
      );
      expect(check.ok).toBe(false);
    }

    // DNS failure fails closed
    const failedDns = await validatePushEndpoint(
      "https://nonexistent.invalid/push",
      {
        lookup: async () => {
          throw new Error("ENOTFOUND");
        },
      }
    );
    expect(failedDns.ok).toBe(false);

    // Valid public push endpoint resolving to public IPv4 or IPv6 is allowed
    const validV4 = await validatePushEndpoint(
      "https://fcm.googleapis.com/fcm/send/abc",
      { lookup: async () => [{ address: "142.250.190.78", family: 4 }] }
    );
    expect(validV4.ok).toBe(true);
    if (validV4.ok) {
      expect(validV4.resolvedAddress).toEqual({
        address: "142.250.190.78",
        family: 4,
      });
    }

    const validV6 = await validatePushEndpoint(
      "https://fcm.googleapis.com/fcm/send/abc",
      {
        lookup: async () => [
          { address: "2607:f8b0:4005:80b::200e", family: 6 },
        ],
      }
    );
    expect(validV6.ok).toBe(true);
    if (validV6.ok) {
      expect(validV6.resolvedAddress).toEqual({
        address: "2607:f8b0:4005:80b::200e",
        family: 6,
      });
    }

    const validLiteralV6 = await validatePushEndpoint(
      "https://[2001:4860:4860::8888]/push"
    );
    expect(validLiteralV6.ok).toBe(true);
    if (validLiteralV6.ok) {
      expect(validLiteralV6.resolvedAddress).toEqual({
        address: "2001:4860:4860::8888",
        family: 6,
      });
    }

    // Defense-in-depth: sendPushToSubscription also blocks unsafe stored endpoints
    process.env.VAPID_PUBLIC_KEY = "pub-key";
    process.env.VAPID_PRIVATE_KEY = "priv-key";
    const blockedSend = await sendPushToSubscription(
      { endpoint: "https://169.254.169.254/latest/meta-data/", p256dh: "k", auth: "a" },
      { title: "Test", body: "Blocked" }
    );
    expect(blockedSend).toEqual({ ok: false, stale: false, code: 400 });
    expect(mockWebPush.sendNotification).not.toHaveBeenCalled();
  });

  it("pins sendPushToSubscription HTTPS agent to the validated IP (no second DNS lookup) and destroys agent", async () => {
    process.env.VAPID_PUBLIC_KEY = "pub-key";
    process.env.VAPID_PRIVATE_KEY = "priv-key";
    process.env.VAPID_SUBJECT = "mailto:test@example.com";
    mockDnsLookup.mockResolvedValueOnce([
      { address: "142.250.190.78", family: 4 },
    ]);

    const destroySpy = vi.spyOn(https.Agent.prototype, "destroy");
    let capturedAgent: https.Agent | undefined;
    mockWebPush.sendNotification.mockImplementationOnce(
      async (_sub: unknown, _payload: unknown, options?: { agent?: https.Agent }) => {
        capturedAgent = options?.agent;
        return { statusCode: 201, body: "", headers: {} };
      }
    );

    const res = await sendPushToSubscription(
      {
        endpoint: "https://fcm.googleapis.com/fcm/send/pinned-test",
        p256dh: "k",
        auth: "a",
      },
      { title: "Lembrete", body: "Aula amanhã" }
    );

    expect(res).toEqual({ ok: true });
    expect(mockDnsLookup).toHaveBeenCalledTimes(1);
    expect(capturedAgent).toBeInstanceOf(https.Agent);
    expect(destroySpy).toHaveBeenCalledTimes(1);

    const agentOptions = (
      capturedAgent as unknown as {
        options: {
          keepAlive?: boolean;
          lookup?: (
            hostname: string,
            options: { all?: boolean },
            cb: (err: Error | null, address: unknown, family?: number) => void
          ) => void;
        };
      }
    ).options;
    expect(agentOptions.keepAlive).toBe(false);
    expect(typeof agentOptions.lookup).toBe("function");

    // Single-address lookup signature returns pinned IP without another DNS call
    const singleCb = vi.fn();
    agentOptions.lookup!("fcm.googleapis.com", {}, singleCb);
    expect(singleCb).toHaveBeenCalledWith(null, "142.250.190.78", 4);

    // Node 20 { all: true } signature returns pinned IP array without another DNS call
    const allCb = vi.fn();
    agentOptions.lookup!("fcm.googleapis.com", { all: true }, allCb);
    expect(allCb).toHaveBeenCalledWith(null, [
      { address: "142.250.190.78", family: 4 },
    ]);

    // Mismatched hostname fails closed
    const mismatchCb = vi.fn();
    agentOptions.lookup!("evil.internal", { all: true }, mismatchCb);
    expect(mismatchCb.mock.calls[0]?.[0]).toBeInstanceOf(Error);

    // Still only the 1 pre-validation DNS lookup ever occurred
    expect(mockDnsLookup).toHaveBeenCalledTimes(1);
  });

  it("returns 404 on POST /api/push/subscribe when an unknown studentId is provided", async () => {
    mockPrisma.student.findUnique.mockResolvedValue(null);
    const req = new NextRequest("http://localhost:3000/api/push/subscribe", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        studentId: "missing-student",
        subscription: {
          endpoint: "https://fcm.googleapis.com/fcm/send/abc",
          keys: { p256dh: "p256dh-key", auth: "auth-key" },
        },
      }),
    });
    const res = await subscribePost(req);
    expect(res.status).toBe(404);
    expect(mockPrisma.pushSubscription.upsert).not.toHaveBeenCalled();
  });

  it("strictly scopes push subscription checks and unsubscribe calls by studentId", async () => {
    const endpoint = "https://fcm.googleapis.com/fcm/send/device-1";
    const subs = [
      { endpoint, student: { id: "st-1" } },
      { endpoint: "https://fcm.googleapis.com/fcm/send/prof", student: null },
    ];

    expect(isSubscriptionMatchingScope(subs, endpoint, "st-1")).toBe(true);
    expect(isSubscriptionMatchingScope(subs, endpoint, "st-2")).toBe(false);
    expect(isSubscriptionMatchingScope(subs, endpoint, undefined)).toBe(false);
    expect(
      isSubscriptionMatchingScope(
        subs,
        "https://fcm.googleapis.com/fcm/send/prof",
        undefined
      )
    ).toBe(true);
    expect(
      isSubscriptionMatchingScope(
        subs,
        "https://fcm.googleapis.com/fcm/send/prof",
        "st-1"
      )
    ).toBe(false);

    const mockFetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify(subs), {
        status: 200,
        headers: { "content-type": "application/json" },
      })
    );
    expect(await resolveScopedPushEnabled(endpoint, "st-1", mockFetch)).toBe(
      true
    );
    expect(await resolveScopedPushEnabled(endpoint, "st-2", mockFetch)).toBe(
      false
    );
    expect(
      await resolveScopedPushEnabled(endpoint, undefined, mockFetch)
    ).toBe(false);

    // Scoped unsubscribe for student only deletes matching studentId
    mockPrisma.pushSubscription.deleteMany.mockResolvedValue({ count: 1 });
    const scopedStudentReq = new NextRequest(
      "http://localhost:3000/api/push/unsubscribe",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ endpoint, studentId: "st-2" }),
      }
    );
    expect((await unsubscribePost(scopedStudentReq)).status).toBe(200);
    expect(mockPrisma.pushSubscription.deleteMany).toHaveBeenCalledWith({
      where: { endpoint, studentId: "st-2" },
    });

    // Scoped unsubscribe for professor general only deletes studentId: null
    const scopedProfReq = new NextRequest(
      "http://localhost:3000/api/push/unsubscribe",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ endpoint, studentId: null }),
      }
    );
    expect((await unsubscribePost(scopedProfReq)).status).toBe(200);
    expect(mockPrisma.pushSubscription.deleteMany).toHaveBeenCalledWith({
      where: { endpoint, studentId: null },
    });
  });

  it("omits sensitive push encryption keys on GET /api/push/subs", async () => {
    mockPrisma.pushSubscription.findMany.mockResolvedValue([]);
    const res = await subsGet();
    expect(res.status).toBe(200);
    const selectArg = mockPrisma.pushSubscription.findMany.mock.calls[0]?.[0]?.select;
    expect(selectArg).toBeDefined();
    expect(selectArg.p256dh).toBeUndefined();
    expect(selectArg.auth).toBeUndefined();
  });

  it("cleans up stale push subscriptions on 410 Gone", async () => {
    process.env.VAPID_PUBLIC_KEY = "pub-key";
    process.env.VAPID_PRIVATE_KEY = "priv-key";
    process.env.VAPID_SUBJECT = "mailto:test@example.com";
    mockWebPush.sendNotification.mockRejectedValue({ statusCode: 410 });
    mockPrisma.pushSubscription.deleteMany.mockResolvedValue({ count: 1 });

    const result = await sendPushToSubscription(
      {
        endpoint: "https://push.example/expired",
        p256dh: "k",
        auth: "a",
      },
      { title: "Teste", body: "Olá" }
    );

    expect(result).toEqual({ ok: false, stale: true, code: 410 });
    expect(mockPrisma.pushSubscription.deleteMany).toHaveBeenCalledWith({
      where: { endpoint: "https://push.example/expired" },
    });
  });

  it("returns error result when VAPID keys are not configured", async () => {
    delete process.env.VAPID_PUBLIC_KEY;
    delete process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
    delete process.env.VAPID_PRIVATE_KEY;

    const result = await sendPushToSubscription(
      { endpoint: "https://push.example/1", p256dh: "k", auth: "a" },
      { title: "Teste", body: "Olá" }
    );
    expect(result).toEqual({ ok: false, stale: false, code: 500 });
    expect(mockWebPush.sendNotification).not.toHaveBeenCalled();
  });
});

describe("formatting & date utilities", () => {
  it("formats BRL currency and local dates accurately", () => {
    expect(formatBRL(120)).toContain("120,00");
    expect(formatBRL(0)).toContain("0,00");

    const parsed = parseLocalDate("2026-08-15");
    expect(parsed.getFullYear()).toBe(2026);
    expect(parsed.getMonth()).toBe(7);
    expect(parsed.getDate()).toBe(15);
    expect(monthKey(parsed)).toBe("2026-08");

    expect(startOfDay(parsed).getHours()).toBe(0);
    expect(endOfDay(parsed).getHours()).toBe(23);
    expect(addDays(parsed, 7).getDate()).toBe(22);
  });
});
