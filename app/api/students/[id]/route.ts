import { NextRequest, NextResponse } from "next/server";
export const dynamic = "force-dynamic";
import { StudentLevel } from "@/lib/generated/prisma/enums";
import { requireApiSession } from "@/lib/auth";
import {
  getPrismaErrorCode,
  readJsonBody,
  VALID_STUDENT_LEVELS,
} from "@/lib/api-errors";
import { prisma } from "@/lib/prisma";

type Params = { params: { id: string } };

export async function GET(_req: NextRequest, { params }: Params) {
  const auth = await requireApiSession();
  if (auth.response) return auth.response;

  const student = await prisma.student.findUnique({
    where: { id: params.id },
    include: {
      lessons: {
        orderBy: { date: "desc" },
        include: { payments: true },
      },
      makeUpCredits: { orderBy: { createdAt: "desc" } },
      pushSubs: {
        select: {
          id: true,
          endpoint: true,
          userAgent: true,
          createdAt: true,
          lastUsed: true,
        },
      },
    },
  });
  if (!student) {
    return NextResponse.json(
      { error: "Aluno não encontrado" },
      { status: 404 }
    );
  }
  return NextResponse.json(student);
}

export async function PUT(req: NextRequest, { params }: Params) {
  const auth = await requireApiSession();
  if (auth.response) return auth.response;

  const parsed = await readJsonBody<{
    name?: unknown;
    phone?: unknown;
    email?: unknown;
    level?: unknown;
    lessonValue?: unknown;
    color?: unknown;
    notes?: unknown;
    active?: unknown;
  }>(req);
  if (!parsed.ok) return parsed.response;

  const { name, phone, email, level, lessonValue, color, notes, active } =
    parsed.data;

  if (typeof name !== "string" || !name.trim()) {
    return NextResponse.json(
      { error: "Nome é obrigatório" },
      { status: 400 }
    );
  }

  const resolvedLevel =
    typeof level === "string" && level.length > 0 ? level : "INICIANTE";
  if (!VALID_STUDENT_LEVELS.has(resolvedLevel)) {
    return NextResponse.json({ error: "Nível inválido" }, { status: 400 });
  }

  const parsedValue = lessonValue != null && lessonValue !== "" ? Number(lessonValue) : 0;
  if (!Number.isFinite(parsedValue) || parsedValue < 0) {
    return NextResponse.json(
      { error: "Valor da aula inválido" },
      { status: 400 }
    );
  }

  try {
    const student = await prisma.student.update({
      where: { id: params.id },
      data: {
        name: name.trim(),
        phone: typeof phone === "string" ? phone.trim() || null : null,
        email: typeof email === "string" ? email.trim() || null : null,
        level: resolvedLevel as StudentLevel,
        lessonValue: parsedValue,
        color: typeof color === "string" ? color.trim() || null : null,
        notes: typeof notes === "string" ? notes.trim() || null : null,
        active: typeof active === "boolean" ? active : undefined,
      },
    });
    return NextResponse.json(student);
  } catch (err) {
    if (getPrismaErrorCode(err) === "P2025") {
      return NextResponse.json(
        { error: "Aluno não encontrado" },
        { status: 404 }
      );
    }
    throw err;
  }
}

export async function PATCH(req: NextRequest, { params }: Params) {
  const auth = await requireApiSession();
  if (auth.response) return auth.response;

  const parsed = await readJsonBody<{
    active?: unknown;
  }>(req);
  if (!parsed.ok) return parsed.response;

  if (typeof parsed.data.active !== "boolean") {
    return NextResponse.json(
      { error: "Campo 'active' (boolean) é obrigatório" },
      { status: 400 }
    );
  }

  try {
    const student = await prisma.student.update({
      where: { id: params.id },
      data: { active: parsed.data.active },
    });
    return NextResponse.json(student);
  } catch (err) {
    if (getPrismaErrorCode(err) === "P2025") {
      return NextResponse.json(
        { error: "Aluno não encontrado" },
        { status: 404 }
      );
    }
    throw err;
  }
}

export async function DELETE(_req: NextRequest, { params }: Params) {
  const auth = await requireApiSession();
  if (auth.response) return auth.response;

  const student = await prisma.student.findUnique({
    where: { id: params.id },
    select: {
      id: true,
      _count: {
        select: { lessons: true, makeUpCredits: true, payments: true },
      },
    },
  });

  if (!student) {
    return NextResponse.json(
      { error: "Aluno não encontrado" },
      { status: 404 }
    );
  }

  const { lessons, makeUpCredits, payments } = student._count;
  if (lessons > 0 || makeUpCredits > 0 || payments > 0) {
    return NextResponse.json(
      {
        error:
          "Não é possível excluir um aluno com histórico de aulas, reposições ou pagamentos. Desative (arquive) o aluno para preservar o histórico.",
        code: "STUDENT_HAS_RECORDS",
        counts: { lessons, makeUpCredits, payments },
      },
      { status: 409 }
    );
  }

  try {
    await prisma.student.delete({ where: { id: params.id } });
    return NextResponse.json({ ok: true, deleted: true });
  } catch (err) {
    const code = getPrismaErrorCode(err);
    if (code === "P2003") {
      return NextResponse.json(
        {
          error:
            "Não é possível excluir um aluno com histórico vinculado. Desative (arquive) o aluno para preservar o histórico.",
          code: "STUDENT_HAS_RECORDS",
        },
        { status: 409 }
      );
    }
    if (code === "P2025") {
      return NextResponse.json(
        { error: "Aluno não encontrado" },
        { status: 404 }
      );
    }
    throw err;
  }
}
