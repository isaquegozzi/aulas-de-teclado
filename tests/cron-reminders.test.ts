import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const { mockPrisma, mockSendPushToStudent } = vi.hoisted(() => ({
  mockPrisma: {
    lesson: {
      findMany: vi.fn(),
    },
  },
  mockSendPushToStudent: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: mockPrisma,
}));

vi.mock("@/lib/push", () => ({
  sendPushToStudent: mockSendPushToStudent,
}));

import { GET as cronGet } from "@/app/api/cron/reminders/route";

describe("GET /api/cron/reminders fail-closed protection & dispatch", () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    process.env = { ...originalEnv };
    process.env.CRON_SECRET = "super-secret-cron-token";
  });

  afterEach(() => {
    vi.useRealTimers();
    process.env = { ...originalEnv };
  });

  it("fails closed with 503 when CRON_SECRET is unset or empty", async () => {
    delete process.env.CRON_SECRET;
    const res1 = await cronGet(
      new NextRequest("http://localhost:3000/api/cron/reminders")
    );
    expect(res1.status).toBe(503);
    expect(mockPrisma.lesson.findMany).not.toHaveBeenCalled();

    process.env.CRON_SECRET = "   ";
    const res2 = await cronGet(
      new NextRequest("http://localhost:3000/api/cron/reminders", {
        headers: { authorization: "Bearer " },
      })
    );
    expect(res2.status).toBe(503);
    expect(mockPrisma.lesson.findMany).not.toHaveBeenCalled();
  });

  it("returns 401 when authorization header is missing or invalid", async () => {
    const missing = await cronGet(
      new NextRequest("http://localhost:3000/api/cron/reminders")
    );
    expect(missing.status).toBe(401);

    const wrongScheme = await cronGet(
      new NextRequest("http://localhost:3000/api/cron/reminders", {
        headers: { authorization: "Basic super-secret-cron-token" },
      })
    );
    expect(wrongScheme.status).toBe(401);

    const wrongToken = await cronGet(
      new NextRequest("http://localhost:3000/api/cron/reminders", {
        headers: { authorization: "Bearer wrong-token" },
      })
    );
    expect(wrongToken.status).toBe(401);
    expect(mockPrisma.lesson.findMany).not.toHaveBeenCalled();
  });

  it("sends reminders for tomorrow's active lessons when authorized", async () => {
    const lessonDate = new Date("2026-08-20T14:00:00.000Z");
    mockPrisma.lesson.findMany.mockResolvedValue([
      {
        id: "lesson-1",
        studentId: "student-1",
        date: lessonDate,
        student: { id: "student-1", name: "Maria", active: true },
      },
      {
        id: "lesson-2",
        studentId: "student-2",
        date: lessonDate,
        student: { id: "student-2", name: "João", active: true },
      },
    ]);
    mockSendPushToStudent
      .mockResolvedValueOnce({ sent: 1, total: 1 })
      .mockResolvedValueOnce({ sent: 0, total: 0 });

    const res = await cronGet(
      new NextRequest("http://localhost:3000/api/cron/reminders", {
        headers: { authorization: "Bearer super-secret-cron-token" },
      })
    );
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json).toEqual({
      ok: true,
      lessonsChecked: 2,
      notificationsSent: 1,
      notes: ["João: sem inscrição push"],
    });
    expect(mockSendPushToStudent).toHaveBeenCalledTimes(2);
  });

  it("queries tomorrow's full America/Sao_Paulo day window and formats 22:30 BRT (01:30 UTC next day) accurately", async () => {
    vi.useFakeTimers();
    // 2026-03-31T01:30:00.000Z is 2026-03-30 22:30 in America/Sao_Paulo -> tomorrow is 2026-03-31 BRT
    vi.setSystemTime(new Date("2026-03-31T01:30:00.000Z"));
    delete process.env.APP_TIMEZONE;

    // Lesson scheduled for 2026-03-31 22:30 BRT = 2026-04-01T01:30:00.000Z
    const lateEveningLesson = new Date("2026-04-01T01:30:00.000Z");
    mockPrisma.lesson.findMany.mockResolvedValue([
      {
        id: "lesson-late",
        studentId: "student-1",
        date: lateEveningLesson,
        student: { id: "student-1", name: "Clara", active: true },
      },
    ]);
    mockSendPushToStudent.mockResolvedValue({ sent: 1, total: 1 });

    const res = await cronGet(
      new NextRequest("http://localhost:3000/api/cron/reminders", {
        headers: { authorization: "Bearer super-secret-cron-token" },
      })
    );
    expect(res.status).toBe(200);

    const queryArg = mockPrisma.lesson.findMany.mock.calls[0]?.[0];
    expect(queryArg.where.date.gte.toISOString()).toBe(
      "2026-03-31T03:00:00.000Z"
    );
    expect(queryArg.where.date.lte.toISOString()).toBe(
      "2026-04-01T02:59:59.999Z"
    );
    expect(lateEveningLesson.getTime()).toBeGreaterThanOrEqual(
      queryArg.where.date.gte.getTime()
    );
    expect(lateEveningLesson.getTime()).toBeLessThanOrEqual(
      queryArg.where.date.lte.getTime()
    );

    expect(mockSendPushToStudent).toHaveBeenCalledWith(
      "student-1",
      expect.objectContaining({
        body: "Você tem aula de teclado amanhã às 22:30.",
      })
    );
  });

  it("respects configurable APP_TIMEZONE when computing reminder window and time", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-03-30T15:00:00.000Z"));
    process.env.APP_TIMEZONE = "America/Manaus"; // UTC-4

    const lessonDate = new Date("2026-04-01T01:30:00.000Z"); // 2026-03-31 21:30 AMT
    mockPrisma.lesson.findMany.mockResolvedValue([
      {
        id: "lesson-amt",
        studentId: "student-1",
        date: lessonDate,
        student: { id: "student-1", name: "Lucas", active: true },
      },
    ]);
    mockSendPushToStudent.mockResolvedValue({ sent: 1, total: 1 });

    const res = await cronGet(
      new NextRequest("http://localhost:3000/api/cron/reminders", {
        headers: { authorization: "Bearer super-secret-cron-token" },
      })
    );
    expect(res.status).toBe(200);

    const queryArg = mockPrisma.lesson.findMany.mock.calls[0]?.[0];
    expect(queryArg.where.date.gte.toISOString()).toBe(
      "2026-03-31T04:00:00.000Z"
    );
    expect(queryArg.where.date.lte.toISOString()).toBe(
      "2026-04-01T03:59:59.999Z"
    );
    expect(mockSendPushToStudent).toHaveBeenCalledWith(
      "student-1",
      expect.objectContaining({
        body: "Você tem aula de teclado amanhã às 21:30.",
      })
    );
  });
});
