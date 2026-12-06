import { NextRequest, NextResponse } from "next/server";
export const dynamic = "force-dynamic";
import { requireApiSession } from "@/lib/auth";
import { readJsonBody } from "@/lib/api-errors";
import { prisma } from "@/lib/prisma";

export async function POST(req: NextRequest) {
  const auth = await requireApiSession();
  if (auth.response) return auth.response;

  const parsed = await readJsonBody<{ endpoint?: unknown; studentId?: unknown }>(
    req
  );
  if (!parsed.ok) return parsed.response;

  const endpoint =
    typeof parsed.data.endpoint === "string"
      ? parsed.data.endpoint.trim()
      : "";
  if (!endpoint) {
    return NextResponse.json({ error: "endpoint ausente" }, { status: 400 });
  }

  const hasStudentScope = Object.prototype.hasOwnProperty.call(
    parsed.data,
    "studentId"
  );
  let where: { endpoint: string; studentId?: string | null } = { endpoint };

  if (hasStudentScope) {
    const rawStudentId = parsed.data.studentId;
    if (rawStudentId === null) {
      where = { endpoint, studentId: null };
    } else if (typeof rawStudentId === "string" && rawStudentId.trim()) {
      where = { endpoint, studentId: rawStudentId.trim() };
    } else if (rawStudentId !== undefined) {
      return NextResponse.json(
        { error: "studentId inválido" },
        { status: 400 }
      );
    }
  }

  try {
    await prisma.pushSubscription.deleteMany({ where });
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: "erro interno" }, { status: 500 });
  }
}
