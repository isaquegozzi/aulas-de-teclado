import { NextRequest, NextResponse } from "next/server";
export const dynamic = "force-dynamic";
import { LessonStatus } from "@/lib/generated/prisma/enums";
import { requireApiSession } from "@/lib/auth";
import {
  parseDateParam,
  readJsonBody,
  VALID_LESSON_STATUSES,
} from "@/lib/api-errors";
import { prisma } from "@/lib/prisma";
import { endOfDay, startOfDay } from "@/lib/format";

export async function GET(req: NextRequest) {
  const auth = await requireApiSession();
  if (auth.response) return auth.response;

  const url = new URL(req.url);
  const from = url.searchParams.get("from");
  const to = url.searchParams.get("to");

  const dateFilter: { gte?: Date; lte?: Date } = {};
  if (from) {
    const parsedFrom = parseDateParam(from);
    if (!parsedFrom) {
      return NextResponse.json(
        { error: "Parâmetro 'from' inválido" },
        { status: 400 }
      );
    }
    dateFilter.gte = startOfDay(parsedFrom);
  }
  if (to) {
    const parsedTo = parseDateParam(to);
    if (!parsedTo) {
      return NextResponse.json(
        { error: "Parâmetro 'to' inválido" },
        { status: 400 }
      );
    }
    dateFilter.lte = endOfDay(parsedTo);
  }

  const lessons = await prisma.lesson.findMany({
    where: Object.keys(dateFilter).length > 0 ? { date: dateFilter } : {},
    orderBy: { date: "asc" },
    include: { student: true },
  });
  return NextResponse.json(lessons);
}

export async function POST(req: NextRequest) {
  const auth = await requireApiSession();
  if (auth.response) return auth.response;

  const parsed = await readJsonBody<{
    studentId?: unknown;
    date?: unknown;
    durationMin?: unknown;
    topic?: unknown;
    material?: unknown;
    status?: unknown;
    value?: unknown;
    paid?: unknown;
    isMakeUp?: unknown;
    makeUpForId?: unknown;
    notes?: unknown;
  }>(req);
  if (!parsed.ok) return parsed.response;

  const {
    studentId,
    date,
    durationMin,
    topic,
    material,
    status,
    value,
    paid,
    isMakeUp,
    makeUpForId,
    notes,
  } = parsed.data;

  if (typeof studentId !== "string" || !studentId.trim() || typeof date !== "string" || !date.trim()) {
    return NextResponse.json(
      { error: "Aluno e data são obrigatórios" },
      { status: 400 }
    );
  }

  const parsedDate = parseDateParam(date);
  if (!parsedDate) {
    return NextResponse.json({ error: "Data inválida" }, { status: 400 });
  }

  const resolvedStatus =
    typeof status === "string" && status.length > 0 ? status : "AGENDADA";
  if (!VALID_LESSON_STATUSES.has(resolvedStatus)) {
    return NextResponse.json({ error: "Status inválido" }, { status: 400 });
  }

  const parsedDuration =
    durationMin != null && durationMin !== "" ? Number(durationMin) : 60;
  if (!Number.isFinite(parsedDuration) || parsedDuration <= 0) {
    return NextResponse.json({ error: "Duração inválida" }, { status: 400 });
  }

  const student = await prisma.student.findUnique({ where: { id: studentId } });
  if (!student) {
    return NextResponse.json(
      { error: "Aluno não encontrado" },
      { status: 404 }
    );
  }

  const parsedValue =
    value != null && value !== "" ? Number(value) : student.lessonValue;
  if (!Number.isFinite(parsedValue) || parsedValue < 0) {
    return NextResponse.json({ error: "Valor inválido" }, { status: 400 });
  }

  const lesson = await prisma.lesson.create({
    data: {
      studentId,
      date: parsedDate,
      durationMin: Math.round(parsedDuration),
      topic: typeof topic === "string" ? topic.trim() || null : null,
      material: typeof material === "string" ? material.trim() || null : null,
      status: resolvedStatus as LessonStatus,
      value: parsedValue,
      paid: Boolean(paid),
      isMakeUp: Boolean(isMakeUp),
      makeUpForId: typeof makeUpForId === "string" ? makeUpForId || null : null,
      notes: typeof notes === "string" ? notes.trim() || null : null,
    },
    include: { student: true },
  });
  return NextResponse.json(lesson, { status: 201 });
}
