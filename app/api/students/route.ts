import { NextRequest, NextResponse } from "next/server";
export const dynamic = "force-dynamic";
import { StudentLevel } from "@/lib/generated/prisma/enums";
import { requireApiSession } from "@/lib/auth";
import { readJsonBody, VALID_STUDENT_LEVELS } from "@/lib/api-errors";
import { prisma } from "@/lib/prisma";

export async function GET() {
  const auth = await requireApiSession();
  if (auth.response) return auth.response;

  const students = await prisma.student.findMany({
    orderBy: { name: "asc" },
    include: {
      _count: { select: { lessons: true, makeUpCredits: true, payments: true } },
    },
  });
  return NextResponse.json(students);
}

export async function POST(req: NextRequest) {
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

  const student = await prisma.student.create({
    data: {
      name: name.trim(),
      phone: typeof phone === "string" ? phone.trim() || null : null,
      email: typeof email === "string" ? email.trim() || null : null,
      level: resolvedLevel as StudentLevel,
      lessonValue: parsedValue,
      color: typeof color === "string" ? color.trim() || null : null,
      notes: typeof notes === "string" ? notes.trim() || null : null,
      active: typeof active === "boolean" ? active : true,
    },
  });
  return NextResponse.json(student, { status: 201 });
}
