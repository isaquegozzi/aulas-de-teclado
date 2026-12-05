import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const { mockRequireSession, mockPrisma } = vi.hoisted(() => ({
  mockRequireSession: vi.fn(),
  mockPrisma: {
    student: {
      count: vi.fn(),
      findMany: vi.fn(),
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
    lesson: {
      findMany: vi.fn(),
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
    makeUpCredit: {
      count: vi.fn(),
      findMany: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
    payment: {
      findMany: vi.fn(),
      create: vi.fn(),
    },
    pushSubscription: {
      findMany: vi.fn(),
      upsert: vi.fn(),
      deleteMany: vi.fn(),
    },
  },
}));

vi.mock("@/lib/auth", async () => {
  const actual = await vi.importActual<typeof import("@/lib/auth")>(
    "@/lib/auth"
  );
  const { NextResponse } = await import("next/server");
  return {
    ...actual,
    requireSession: mockRequireSession,
    requireApiSession: async () => {
      const session = await mockRequireSession();
      if (!session) {
        return {
          session: null,
          response: NextResponse.json(
            { error: "Não autenticado" },
            { status: 401 }
          ),
        };
      }
      return { session, response: null };
    },
  };
});

vi.mock("@/lib/prisma", () => ({
  prisma: mockPrisma,
}));

import { GET as dashboardGet } from "@/app/api/dashboard/route";
import {
  GET as studentsGet,
  POST as studentsPost,
} from "@/app/api/students/route";
import {
  GET as studentGet,
  PUT as studentPut,
  PATCH as studentPatch,
  DELETE as studentDelete,
} from "@/app/api/students/[id]/route";
import {
  GET as lessonsGet,
  POST as lessonsPost,
} from "@/app/api/lessons/route";
import {
  GET as lessonGet,
  PUT as lessonPut,
  DELETE as lessonDelete,
} from "@/app/api/lessons/[id]/route";
import {
  GET as makeupsGet,
  POST as makeupsPost,
  PUT as makeupsPut,
} from "@/app/api/makeups/route";
import {
  GET as paymentsGet,
  POST as paymentsPost,
} from "@/app/api/payments/route";
import { GET as pushSubsGet } from "@/app/api/push/subs/route";
import { POST as pushSubscribePost } from "@/app/api/push/subscribe/route";
import { POST as pushUnsubscribePost } from "@/app/api/push/unsubscribe/route";
import { POST as pushTestPost } from "@/app/api/push/test/route";

describe("private API routes require an authenticated session", () => {
  beforeEach(() => {
    mockRequireSession.mockResolvedValue(null);
  });

  const jsonReq = (path: string, method: string, body: unknown = {}) =>
    new NextRequest(`http://localhost:3000${path}`, {
      method,
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });

  const cases: Array<{ name: string; run: () => Promise<Response> }> = [
    {
      name: "GET /api/dashboard",
      run: () =>
        dashboardGet(new NextRequest("http://localhost:3000/api/dashboard")),
    },
    {
      name: "GET /api/students",
      run: () => studentsGet(),
    },
    {
      name: "POST /api/students",
      run: () => studentsPost(jsonReq("/api/students", "POST", { name: "Ana" })),
    },
    {
      name: "GET /api/students/[id]",
      run: () =>
        studentGet(new NextRequest("http://localhost:3000/api/students/1"), {
          params: { id: "1" },
        }),
    },
    {
      name: "PUT /api/students/[id]",
      run: () =>
        studentPut(jsonReq("/api/students/1", "PUT", { name: "Ana" }), {
          params: { id: "1" },
        }),
    },
    {
      name: "PATCH /api/students/[id]",
      run: () =>
        studentPatch(jsonReq("/api/students/1", "PATCH", { active: false }), {
          params: { id: "1" },
        }),
    },
    {
      name: "DELETE /api/students/[id]",
      run: () =>
        studentDelete(
          new NextRequest("http://localhost:3000/api/students/1", {
            method: "DELETE",
          }),
          { params: { id: "1" } }
        ),
    },
    {
      name: "GET /api/lessons",
      run: () =>
        lessonsGet(new NextRequest("http://localhost:3000/api/lessons")),
    },
    {
      name: "POST /api/lessons",
      run: () =>
        lessonsPost(
          jsonReq("/api/lessons", "POST", {
            studentId: "1",
            date: "2026-08-15T10:00:00Z",
          })
        ),
    },
    {
      name: "GET /api/lessons/[id]",
      run: () =>
        lessonGet(new NextRequest("http://localhost:3000/api/lessons/1"), {
          params: { id: "1" },
        }),
    },
    {
      name: "PUT /api/lessons/[id]",
      run: () =>
        lessonPut(jsonReq("/api/lessons/1", "PUT", { paid: true }), {
          params: { id: "1" },
        }),
    },
    {
      name: "DELETE /api/lessons/[id]",
      run: () =>
        lessonDelete(
          new NextRequest("http://localhost:3000/api/lessons/1", {
            method: "DELETE",
          }),
          { params: { id: "1" } }
        ),
    },
    {
      name: "GET /api/makeups",
      run: () => makeupsGet(),
    },
    {
      name: "POST /api/makeups",
      run: () =>
        makeupsPost(
          jsonReq("/api/makeups", "POST", { studentId: "1", reason: "Falta" })
        ),
    },
    {
      name: "PUT /api/makeups",
      run: () => makeupsPut(jsonReq("/api/makeups", "PUT", { id: "1" })),
    },
    {
      name: "GET /api/payments",
      run: () => paymentsGet(),
    },
    {
      name: "POST /api/payments",
      run: () =>
        paymentsPost(
          jsonReq("/api/payments", "POST", { studentId: "1", amount: 100 })
        ),
    },
    {
      name: "GET /api/push/subs",
      run: () => pushSubsGet(),
    },
    {
      name: "POST /api/push/subscribe",
      run: () =>
        pushSubscribePost(
          jsonReq("/api/push/subscribe", "POST", {
            subscription: {
              endpoint: "https://push.example/1",
              keys: { p256dh: "k", auth: "a" },
            },
          })
        ),
    },
    {
      name: "POST /api/push/unsubscribe",
      run: () =>
        pushUnsubscribePost(
          jsonReq("/api/push/unsubscribe", "POST", {
            endpoint: "https://push.example/1",
          })
        ),
    },
    {
      name: "POST /api/push/test",
      run: () =>
        pushTestPost(jsonReq("/api/push/test", "POST", { studentId: "1" })),
    },
  ];

  it.each(cases)("returns 401 for unauthenticated $name", async ({ run }) => {
    const res = await run();
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "Não autenticado" });
  });
});
