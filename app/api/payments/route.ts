import { NextRequest, NextResponse } from "next/server";
export const dynamic = "force-dynamic";
import { PaymentStatus } from "@/lib/generated/prisma/enums";
import { requireApiSession } from "@/lib/auth";
import {
  getPrismaErrorCode,
  readJsonBody,
  VALID_PAYMENT_STATUSES,
} from "@/lib/api-errors";
import { prisma } from "@/lib/prisma";

export async function GET() {
  const auth = await requireApiSession();
  if (auth.response) return auth.response;

  const payments = await prisma.payment.findMany({
    orderBy: { createdAt: "desc" },
    include: { student: true },
    take: 200,
  });
  return NextResponse.json(payments);
}

export async function POST(req: NextRequest) {
  const auth = await requireApiSession();
  if (auth.response) return auth.response;

  const parsed = await readJsonBody<{
    studentId?: unknown;
    lessonId?: unknown;
    amount?: unknown;
    status?: unknown;
    method?: unknown;
    notes?: unknown;
  }>(req);
  if (!parsed.ok) return parsed.response;

  const { studentId, lessonId, amount, status, method, notes } = parsed.data;

  if (typeof studentId !== "string" || !studentId.trim() || amount == null) {
    return NextResponse.json(
      { error: "Aluno e valor são obrigatórios" },
      { status: 400 }
    );
  }

  const isValidAmountInput =
    typeof amount === "number" ||
    (typeof amount === "string" && amount.trim().length > 0);
  if (!isValidAmountInput) {
    return NextResponse.json({ error: "Valor inválido" }, { status: 400 });
  }

  const parsedAmount = Number(amount);
  if (!Number.isFinite(parsedAmount) || parsedAmount < 0) {
    return NextResponse.json({ error: "Valor inválido" }, { status: 400 });
  }

  const effectiveStatus =
    typeof status === "string" && status.length > 0 ? status : "PAGO";
  if (!VALID_PAYMENT_STATUSES.has(effectiveStatus)) {
    return NextResponse.json({ error: "Status inválido" }, { status: 400 });
  }

  const cleanStudentId = studentId.trim();
  const cleanLessonId =
    typeof lessonId === "string" ? lessonId.trim() || null : null;

  try {
    const result = await prisma.$transaction(async (tx) => {
      const student = await tx.student.findUnique({
        where: { id: cleanStudentId },
        select: { id: true },
      });
      if (!student) {
        return {
          ok: false as const,
          status: 404,
          error: "Aluno não encontrado",
        };
      }

      if (cleanLessonId) {
        const lesson = await tx.lesson.findUnique({
          where: { id: cleanLessonId },
          select: { id: true, studentId: true },
        });
        if (!lesson) {
          return {
            ok: false as const,
            status: 404,
            error: "Aula não encontrada",
          };
        }
        if (lesson.studentId !== cleanStudentId) {
          return {
            ok: false as const,
            status: 400,
            error: "A aula informada não pertence ao aluno selecionado",
          };
        }
      }

      const payment = await tx.payment.create({
        data: {
          studentId: cleanStudentId,
          lessonId: cleanLessonId,
          amount: parsedAmount,
          status: effectiveStatus as PaymentStatus,
          method: typeof method === "string" ? method.trim() || null : null,
          notes: typeof notes === "string" ? notes.trim() || null : null,
          paidAt: effectiveStatus === "PAGO" ? new Date() : null,
        },
        include: { student: true },
      });

      if (cleanLessonId) {
        await tx.lesson.update({
          where: { id: cleanLessonId, studentId: cleanStudentId },
          data: { paid: effectiveStatus === "PAGO" },
        });
      }

      return { ok: true as const, payment };
    });

    if (!result.ok) {
      return NextResponse.json(
        { error: result.error },
        { status: result.status }
      );
    }

    return NextResponse.json(result.payment, { status: 201 });
  } catch (err) {
    const code = getPrismaErrorCode(err);
    if (code === "P2003" || code === "P2025") {
      return NextResponse.json(
        { error: "Aluno ou aula não encontrado" },
        { status: 404 }
      );
    }
    throw err;
  }
}
