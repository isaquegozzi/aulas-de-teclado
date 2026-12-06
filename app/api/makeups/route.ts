import { NextRequest, NextResponse } from "next/server";
export const dynamic = "force-dynamic";
import { requireApiSession } from "@/lib/auth";
import { getPrismaErrorCode, readJsonBody } from "@/lib/api-errors";
import { prisma } from "@/lib/prisma";
import {
  addCalendarDaysToKey,
  getAppTimeZone,
  getDateKeyBoundsInTimeZone,
  getDayBoundsInTimeZone,
} from "@/lib/timezone";

export async function GET() {
  const auth = await requireApiSession();
  if (auth.response) return auth.response;

  const timeZone = getAppTimeZone();
  const todayBounds = getDayBoundsInTimeZone(new Date(), timeZone);
  const today = todayBounds.start;
  const endDateKey = addCalendarDaysToKey(todayBounds.dateKey, 14);
  const windowEnd = getDateKeyBoundsInTimeZone(endDateKey, timeZone)!.end;

  const credits = await prisma.makeUpCredit.findMany({
    where: { used: false, student: { active: true } },
    orderBy: { createdAt: "asc" },
    include: { student: true },
  });

  const pendingLessons = await prisma.lesson.findMany({
    where: {
      status: "AGENDADA",
      date: { gte: today, lte: windowEnd },
    },
    orderBy: { date: "asc" },
    include: { student: true },
  });

  return NextResponse.json({ credits, pendingLessons });
}

export async function POST(req: NextRequest) {
  const auth = await requireApiSession();
  if (auth.response) return auth.response;

  const parsed = await readJsonBody<{
    studentId?: unknown;
    reason?: unknown;
    lessonId?: unknown;
  }>(req);
  if (!parsed.ok) return parsed.response;

  const { studentId, reason, lessonId } = parsed.data;

  if (
    typeof studentId !== "string" ||
    !studentId.trim() ||
    typeof reason !== "string" ||
    !reason.trim()
  ) {
    return NextResponse.json(
      { error: "Aluno e motivo são obrigatórios" },
      { status: 400 }
    );
  }

  try {
    const credit = await prisma.makeUpCredit.create({
      data: {
        studentId: studentId.trim(),
        reason: reason.trim(),
        lessonId:
          typeof lessonId === "string" ? lessonId.trim() || null : null,
      },
      include: { student: true },
    });
    return NextResponse.json(credit, { status: 201 });
  } catch (err) {
    if (getPrismaErrorCode(err) === "P2003") {
      return NextResponse.json(
        { error: "Aluno não encontrado" },
        { status: 404 }
      );
    }
    throw err;
  }
}

export async function PUT(req: NextRequest) {
  const auth = await requireApiSession();
  if (auth.response) return auth.response;

  const parsed = await readJsonBody<{ id?: unknown }>(req);
  if (!parsed.ok) return parsed.response;

  const id = typeof parsed.data.id === "string" ? parsed.data.id.trim() : "";
  if (!id) {
    return NextResponse.json({ error: "id ausente" }, { status: 400 });
  }

  try {
    const credit = await prisma.makeUpCredit.update({
      where: { id },
      data: { used: true, usedAt: new Date() },
    });
    return NextResponse.json(credit);
  } catch (err) {
    if (getPrismaErrorCode(err) === "P2025") {
      return NextResponse.json(
        { error: "Crédito de reposição não encontrado" },
        { status: 404 }
      );
    }
    throw err;
  }
}
