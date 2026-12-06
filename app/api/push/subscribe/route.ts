import { NextRequest, NextResponse } from "next/server";
export const dynamic = "force-dynamic";
import { requireApiSession } from "@/lib/auth";
import { readJsonBody } from "@/lib/api-errors";
import { prisma } from "@/lib/prisma";
import { validatePushEndpoint } from "@/lib/push-endpoint";

export async function POST(req: NextRequest) {
  const auth = await requireApiSession();
  if (auth.response) return auth.response;

  const parsed = await readJsonBody<{
    subscription?: {
      endpoint?: unknown;
      keys?: { p256dh?: unknown; auth?: unknown };
    };
    studentId?: unknown;
  }>(req);
  if (!parsed.ok) return parsed.response;

  const { subscription, studentId } = parsed.data;
  const endpoint =
    typeof subscription?.endpoint === "string"
      ? subscription.endpoint.trim()
      : "";
  const p256dh =
    typeof subscription?.keys?.p256dh === "string"
      ? subscription.keys.p256dh.trim()
      : "";
  const authKey =
    typeof subscription?.keys?.auth === "string"
      ? subscription.keys.auth.trim()
      : "";

  if (!endpoint || !p256dh || !authKey) {
    return NextResponse.json(
      { error: "subscription inválida" },
      { status: 400 }
    );
  }

  const endpointCheck = await validatePushEndpoint(endpoint);
  if (!endpointCheck.ok) {
    return NextResponse.json(
      { error: "subscription inválida" },
      { status: 400 }
    );
  }

  const cleanStudentId =
    typeof studentId === "string" ? studentId.trim() || null : null;

  try {
    let resolvedStudentId: string | null = null;
    if (cleanStudentId) {
      const student = await prisma.student.findUnique({
        where: { id: cleanStudentId },
        select: { id: true },
      });
      if (!student) {
        return NextResponse.json(
          { error: "Aluno não encontrado" },
          { status: 404 }
        );
      }
      resolvedStudentId = student.id;
    }

    const data = {
      endpoint: endpointCheck.normalizedUrl,
      p256dh,
      auth: authKey,
      userAgent: req.headers.get("user-agent")?.slice(0, 255) ?? null,
      studentId: resolvedStudentId,
    };

    await prisma.pushSubscription.upsert({
      where: { endpoint: endpointCheck.normalizedUrl },
      create: data,
      update: { ...data, lastUsed: new Date() },
    });

    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: "erro interno" }, { status: 500 });
  }
}
