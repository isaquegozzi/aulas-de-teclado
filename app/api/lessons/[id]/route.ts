import { NextRequest, NextResponse } from "next/server";
export const dynamic = "force-dynamic";
import { LessonStatus } from "@/lib/generated/prisma/enums";
import { requireApiSession } from "@/lib/auth";
import {
  getPrismaErrorCode,
  parseDateParam,
  readJsonBody,
  VALID_LESSON_STATUSES,
} from "@/lib/api-errors";
import { prisma } from "@/lib/prisma";

type Params = { params: { id: string } };

export async function GET(_req: NextRequest, { params }: Params) {
  const auth = await requireApiSession();
  if (auth.response) return auth.response;

  const lesson = await prisma.lesson.findUnique({
    where: { id: params.id },
    include: { student: true, payments: true },
  });
  if (!lesson) {
    return NextResponse.json(
      { error: "Aula não encontrada" },
      { status: 404 }
    );
  }
  return NextResponse.json(lesson);
}

export async function PUT(req: NextRequest, { params }: Params) {
  const auth = await requireApiSession();
  if (auth.response) return auth.response;

  const parsed = await readJsonBody<{
    date?: unknown;
    durationMin?: unknown;
    topic?: unknown;
    material?: unknown;
    status?: unknown;
    value?: unknown;
    paid?: unknown;
    isMakeUp?: unknown;
    notes?: unknown;
  }>(req);
  if (!parsed.ok) return parsed.response;

  const body = parsed.data;

  let parsedDate: Date | undefined;
  if (body.date !== undefined) {
    if (typeof body.date !== "string") {
      return NextResponse.json({ error: "Data inválida" }, { status: 400 });
    }
    const candidate = parseDateParam(body.date);
    if (!candidate) {
      return NextResponse.json({ error: "Data inválida" }, { status: 400 });
    }
    parsedDate = candidate;
  }

  let parsedStatus: LessonStatus | undefined;
  if (body.status !== undefined) {
    if (typeof body.status !== "string" || !VALID_LESSON_STATUSES.has(body.status)) {
      return NextResponse.json({ error: "Status inválido" }, { status: 400 });
    }
    parsedStatus = body.status as LessonStatus;
  }

  let parsedDuration: number | undefined;
  if (body.durationMin != null) {
    const n = Number(body.durationMin);
    if (!Number.isFinite(n) || n <= 0) {
      return NextResponse.json({ error: "Duração inválida" }, { status: 400 });
    }
    parsedDuration = Math.round(n);
  }

  let parsedValue: number | undefined;
  if (body.value != null) {
    const n = Number(body.value);
    if (!Number.isFinite(n) || n < 0) {
      return NextResponse.json({ error: "Valor inválido" }, { status: 400 });
    }
    parsedValue = n;
  }

  try {
    const lesson = await prisma.lesson.update({
      where: { id: params.id },
      data: {
        date: parsedDate,
        durationMin: parsedDuration,
        topic:
          body.topic !== undefined
            ? typeof body.topic === "string"
              ? body.topic.trim() || null
              : null
            : undefined,
        material:
          body.material !== undefined
            ? typeof body.material === "string"
              ? body.material.trim() || null
              : null
            : undefined,
        status: parsedStatus,
        value: parsedValue,
        paid: body.paid !== undefined ? Boolean(body.paid) : undefined,
        isMakeUp:
          body.isMakeUp !== undefined ? Boolean(body.isMakeUp) : undefined,
        notes:
          body.notes !== undefined
            ? typeof body.notes === "string"
              ? body.notes.trim() || null
              : null
            : undefined,
      },
      include: { student: true },
    });
    return NextResponse.json(lesson);
  } catch (err) {
    if (getPrismaErrorCode(err) === "P2025") {
      return NextResponse.json(
        { error: "Aula não encontrada" },
        { status: 404 }
      );
    }
    throw err;
  }
}

export async function DELETE(_req: NextRequest, { params }: Params) {
  const auth = await requireApiSession();
  if (auth.response) return auth.response;

  try {
    await prisma.lesson.delete({ where: { id: params.id } });
    return NextResponse.json({ ok: true });
  } catch (err) {
    if (getPrismaErrorCode(err) === "P2025") {
      return NextResponse.json(
        { error: "Aula não encontrada" },
        { status: 404 }
      );
    }
    throw err;
  }
}
