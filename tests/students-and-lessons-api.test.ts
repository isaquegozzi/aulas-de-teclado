import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const { mockPrisma } = vi.hoisted(() => {
  const client = {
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
    $transaction: vi.fn(),
  };
  return { mockPrisma: client };
});

vi.mock("@/lib/auth", () => ({
  requireApiSession: async () => ({
    session: { name: "Professor", role: "professor" as const },
    response: null,
  }),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: mockPrisma,
}));

import {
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
  PUT as lessonPut,
  DELETE as lessonDelete,
} from "@/app/api/lessons/[id]/route";
import { GET as dashboardGet } from "@/app/api/dashboard/route";
import { POST as paymentsPost } from "@/app/api/payments/route";
import {
  POST as makeupsPost,
  PUT as makeupsPut,
} from "@/app/api/makeups/route";

const jsonReq = (path: string, method: string, body: unknown) =>
  new NextRequest(`http://localhost:3000${path}`, {
    method,
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });

describe("students API validation, active toggle & delete/archive rules", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("validates required name, level and lessonValue on POST /api/students", async () => {
    const emptyName = await studentsPost(
      jsonReq("/api/students", "POST", { name: "   " })
    );
    expect(emptyName.status).toBe(400);

    const badLevel = await studentsPost(
      jsonReq("/api/students", "POST", { name: "Ana", level: "MESTRE" })
    );
    expect(badLevel.status).toBe(400);

    const negativeValue = await studentsPost(
      jsonReq("/api/students", "POST", { name: "Ana", lessonValue: -50 })
    );
    expect(negativeValue.status).toBe(400);
  });

  it("updates student active status via PUT and PATCH", async () => {
    mockPrisma.student.update.mockResolvedValue({
      id: "st-1",
      name: "Ana",
      active: false,
    });

    const putRes = await studentPut(
      jsonReq("/api/students/st-1", "PUT", {
        name: "Ana",
        level: "INTERMEDIARIO",
        lessonValue: 120,
        active: false,
      }),
      { params: { id: "st-1" } }
    );
    expect(putRes.status).toBe(200);
    expect(mockPrisma.student.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "st-1" },
        data: expect.objectContaining({ active: false, lessonValue: 120 }),
      })
    );

    const patchBad = await studentPatch(
      jsonReq("/api/students/st-1", "PATCH", { active: "yes" }),
      { params: { id: "st-1" } }
    );
    expect(patchBad.status).toBe(400);

    const patchRes = await studentPatch(
      jsonReq("/api/students/st-1", "PATCH", { active: true }),
      { params: { id: "st-1" } }
    );
    expect(patchRes.status).toBe(200);
  });

  it("returns 409 Conflict instead of 500 when deleting a student with lessons", async () => {
    mockPrisma.student.findUnique.mockResolvedValue({
      id: "st-1",
      _count: { lessons: 3, makeUpCredits: 0, payments: 1 },
    });

    const res = await studentDelete(
      new NextRequest("http://localhost:3000/api/students/st-1", {
        method: "DELETE",
      }),
      { params: { id: "st-1" } }
    );
    expect(res.status).toBe(409);
    const json = await res.json();
    expect(json.code).toBe("STUDENT_HAS_RECORDS");
    expect(json.counts).toEqual({ lessons: 3, makeUpCredits: 0, payments: 1 });
    expect(mockPrisma.student.delete).not.toHaveBeenCalled();
  });

  it("deletes a student cleanly when there are no linked records", async () => {
    mockPrisma.student.findUnique.mockResolvedValue({
      id: "st-2",
      _count: { lessons: 0, makeUpCredits: 0, payments: 0 },
    });
    mockPrisma.student.delete.mockResolvedValue({ id: "st-2" });

    const res = await studentDelete(
      new NextRequest("http://localhost:3000/api/students/st-2", {
        method: "DELETE",
      }),
      { params: { id: "st-2" } }
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, deleted: true });
    expect(mockPrisma.student.delete).toHaveBeenCalledWith({
      where: { id: "st-2" },
    });
  });

  it("omits sensitive push key material on GET /api/students/[id]", async () => {
    mockPrisma.student.findUnique.mockResolvedValue({
      id: "st-1",
      name: "Ana",
      lessons: [],
      makeUpCredits: [],
      pushSubs: [{ id: "sub-1", endpoint: "https://push.example/1" }],
    });

    const res = await studentGet(
      new NextRequest("http://localhost:3000/api/students/st-1"),
      { params: { id: "st-1" } }
    );
    expect(res.status).toBe(200);
    expect(mockPrisma.student.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({
        include: expect.objectContaining({
          pushSubs: {
            select: {
              id: true,
              endpoint: true,
              userAgent: true,
              createdAt: true,
              lastUsed: true,
            },
          },
        }),
      })
    );
  });
});

describe("lessons, dashboard, makeups & payments business logic", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockPrisma.$transaction.mockImplementation(
      async (cb: (tx: typeof mockPrisma) => Promise<unknown>) => cb(mockPrisma)
    );
  });

  it("preserves both gte and lte filters in America/Sao_Paulo bounds when querying lessons with from & to", async () => {
    mockPrisma.lesson.findMany.mockResolvedValue([]);

    const res = await lessonsGet(
      new NextRequest(
        "http://localhost:3000/api/lessons?from=2026-03-31&to=2026-03-31"
      )
    );
    expect(res.status).toBe(200);

    const callArg = mockPrisma.lesson.findMany.mock.calls[0]?.[0];
    expect(callArg.where.date.gte).toBeInstanceOf(Date);
    expect(callArg.where.date.lte).toBeInstanceOf(Date);
    expect(callArg.where.date.gte.toISOString()).toBe(
      "2026-03-31T03:00:00.000Z"
    );
    expect(callArg.where.date.lte.toISOString()).toBe(
      "2026-04-01T02:59:59.999Z"
    );
  });

  it("rejects invalid date filters on GET /api/lessons", async () => {
    const res = await lessonsGet(
      new NextRequest("http://localhost:3000/api/lessons?from=not-a-date")
    );
    expect(res.status).toBe(400);
  });

  it("creates lessons using student default lessonValue and preserves paid flag", async () => {
    mockPrisma.student.findUnique.mockResolvedValue({
      id: "st-1",
      name: "Ana",
      lessonValue: 150,
    });
    mockPrisma.lesson.create.mockImplementation(({ data }) =>
      Promise.resolve({ id: "les-1", ...data })
    );

    const res = await lessonsPost(
      jsonReq("/api/lessons", "POST", {
        studentId: "st-1",
        date: "2026-08-15T14:00:00.000Z",
        paid: true,
      })
    );
    expect(res.status).toBe(201);
    expect(mockPrisma.lesson.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          value: 150,
          paid: true,
          durationMin: 60,
          status: "AGENDADA",
        }),
      })
    );
  });

  it("returns 404 when updating or deleting a non-existent lesson", async () => {
    mockPrisma.lesson.update.mockRejectedValue({ code: "P2025" });
    mockPrisma.lesson.delete.mockRejectedValue({ code: "P2025" });

    const putRes = await lessonPut(
      jsonReq("/api/lessons/missing", "PUT", { paid: true }),
      { params: { id: "missing" } }
    );
    expect(putRes.status).toBe(404);

    const delRes = await lessonDelete(
      new NextRequest("http://localhost:3000/api/lessons/missing", {
        method: "DELETE",
      }),
      { params: { id: "missing" } }
    );
    expect(delRes.status).toBe(404);
  });

  it("computes monthlyRevenue and monthlyPending correctly on GET /api/dashboard", async () => {
    const badMonth = await dashboardGet(
      new NextRequest("http://localhost:3000/api/dashboard?month=2026-99")
    );
    expect(badMonth.status).toBe(400);

    mockPrisma.student.count.mockResolvedValueOnce(10).mockResolvedValueOnce(8);
    mockPrisma.lesson.findMany
      .mockResolvedValueOnce([]) // upcoming
      .mockResolvedValueOnce([]) // today
      .mockResolvedValueOnce([
        { paid: true, status: "CONCLUIDA", value: 120 },
        { paid: false, status: "AGENDADA", value: 100 },
        { paid: false, status: "CANCELADA", value: 90 },
        { paid: false, status: "FALTA", value: 80 },
      ]);
    mockPrisma.makeUpCredit.count.mockResolvedValue(2);

    const res = await dashboardGet(
      new NextRequest("http://localhost:3000/api/dashboard?month=2026-03")
    );
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.monthlyRevenue).toBe(120);
    expect(json.monthlyPending).toBe(100);
    expect(json.outstandingCredits).toBe(2);
    expect(json.monthLabel).toBe("2026-03");

    const monthQueryArg = mockPrisma.lesson.findMany.mock.calls[2]?.[0];
    expect(monthQueryArg.where.date.gte.toISOString()).toBe(
      "2026-03-01T03:00:00.000Z"
    );
    expect(monthQueryArg.where.date.lte.toISOString()).toBe(
      "2026-04-01T02:59:59.999Z"
    );
  });

  it("wraps payment creation and lesson update in $transaction and validates studentId ownership", async () => {
    mockPrisma.student.findUnique.mockResolvedValue({ id: "st-1" });
    mockPrisma.lesson.findUnique.mockResolvedValue({
      id: "les-1",
      studentId: "st-1",
    });
    mockPrisma.payment.create.mockResolvedValue({
      id: "pay-1",
      status: "PAGO",
      amount: 120,
    });
    mockPrisma.lesson.update.mockResolvedValue({ id: "les-1", paid: true });

    const res = await paymentsPost(
      jsonReq("/api/payments", "POST", {
        studentId: "st-1",
        lessonId: "les-1",
        amount: 120,
      })
    );
    expect(res.status).toBe(201);
    expect(mockPrisma.$transaction).toHaveBeenCalledTimes(1);
    expect(mockPrisma.student.findUnique).toHaveBeenCalledWith({
      where: { id: "st-1" },
      select: { id: true },
    });
    expect(mockPrisma.lesson.findUnique).toHaveBeenCalledWith({
      where: { id: "les-1" },
      select: { id: true, studentId: true },
    });
    expect(mockPrisma.payment.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          studentId: "st-1",
          lessonId: "les-1",
          status: "PAGO",
          paidAt: expect.any(Date),
        }),
      })
    );
    expect(mockPrisma.lesson.update).toHaveBeenCalledWith({
      where: { id: "les-1", studentId: "st-1" },
      data: { paid: true },
    });
  });

  it("rejects POST /api/payments when student or lesson is missing or lesson belongs to another student", async () => {
    // Missing student -> 404
    mockPrisma.student.findUnique.mockResolvedValueOnce(null);
    const missingStudent = await paymentsPost(
      jsonReq("/api/payments", "POST", { studentId: "missing", amount: 100 })
    );
    expect(missingStudent.status).toBe(404);
    expect(mockPrisma.payment.create).not.toHaveBeenCalled();

    // Missing lesson -> 404
    mockPrisma.student.findUnique.mockResolvedValueOnce({ id: "st-1" });
    mockPrisma.lesson.findUnique.mockResolvedValueOnce(null);
    const missingLesson = await paymentsPost(
      jsonReq("/api/payments", "POST", {
        studentId: "st-1",
        lessonId: "les-missing",
        amount: 100,
      })
    );
    expect(missingLesson.status).toBe(404);
    expect(mockPrisma.payment.create).not.toHaveBeenCalled();

    // Cross-student lesson ownership mismatch -> 400
    mockPrisma.student.findUnique.mockResolvedValueOnce({ id: "st-1" });
    mockPrisma.lesson.findUnique.mockResolvedValueOnce({
      id: "les-of-other",
      studentId: "st-2",
    });
    const mismatch = await paymentsPost(
      jsonReq("/api/payments", "POST", {
        studentId: "st-1",
        lessonId: "les-of-other",
        amount: 100,
      })
    );
    expect(mismatch.status).toBe(400);
    expect(mockPrisma.payment.create).not.toHaveBeenCalled();
    expect(mockPrisma.lesson.update).not.toHaveBeenCalled();

    // Payment without lessonId succeeds inside transaction without updating any lesson
    mockPrisma.student.findUnique.mockResolvedValueOnce({ id: "st-1" });
    mockPrisma.payment.create.mockResolvedValueOnce({
      id: "pay-2",
      studentId: "st-1",
      lessonId: null,
      amount: 80,
      status: "PAGO",
    });
    const noLesson = await paymentsPost(
      jsonReq("/api/payments", "POST", { studentId: "st-1", amount: 80 })
    );
    expect(noLesson.status).toBe(201);
    expect(mockPrisma.lesson.update).not.toHaveBeenCalled();

    // Invalid amount types (booleans, empty/whitespace strings, arrays/objects) -> 400
    for (const badAmount of [true, false, "", "   ", [], {}]) {
      const badRes = await paymentsPost(
        jsonReq("/api/payments", "POST", {
          studentId: "st-1",
          amount: badAmount,
        })
      );
      expect(badRes.status, `expected 400 for amount=${JSON.stringify(badAmount)}`).toBe(400);
    }
    expect(mockPrisma.$transaction).toHaveBeenCalledTimes(4);
  });

  it("creates makeup credits and returns 404 when marking missing credit as used", async () => {
    mockPrisma.makeUpCredit.create.mockResolvedValue({
      id: "cr-1",
      studentId: "st-1",
      reason: "Chuva forte",
    });

    const created = await makeupsPost(
      jsonReq("/api/makeups", "POST", {
        studentId: "st-1",
        reason: "Chuva forte",
      })
    );
    expect(created.status).toBe(201);

    mockPrisma.makeUpCredit.update.mockRejectedValue({ code: "P2025" });
    const missing = await makeupsPut(
      jsonReq("/api/makeups", "PUT", { id: "missing" })
    );
    expect(missing.status).toBe(404);
  });
});
