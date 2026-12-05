import { NextRequest, NextResponse } from "next/server";
export const dynamic = "force-dynamic";
import { requireApiSession } from "@/lib/auth";
import { readJsonBody } from "@/lib/api-errors";
import { prisma } from "@/lib/prisma";
import { sendPushToStudent } from "@/lib/push";

export async function POST(req: NextRequest) {
  const auth = await requireApiSession();
  if (auth.response) return auth.response;

  const parsed = await readJsonBody<{
    studentId?: unknown;
    title?: unknown;
    body?: unknown;
  }>(req);
  if (!parsed.ok) return parsed.response;

  const studentId =
    typeof parsed.data.studentId === "string"
      ? parsed.data.studentId.trim()
      : "";
  const title =
    typeof parsed.data.title === "string" ? parsed.data.title.trim() : "";
  const body =
    typeof parsed.data.body === "string" ? parsed.data.body.trim() : "";

  if (!studentId) {
    return NextResponse.json({ error: "studentId ausente" }, { status: 400 });
  }

  const student = await prisma.student.findUnique({ where: { id: studentId } });
  if (!student) {
    return NextResponse.json(
      { error: "Aluno não encontrado" },
      { status: 404 }
    );
  }

  const res = await sendPushToStudent(studentId, {
    title: title || `Notificação de ${student.name}`,
    body: body || "Teste de notificação.",
    url: "/",
  });

  return NextResponse.json(res);
}
