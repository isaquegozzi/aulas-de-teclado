import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const { mockPrisma, mockWebPush } = vi.hoisted(() => ({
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
