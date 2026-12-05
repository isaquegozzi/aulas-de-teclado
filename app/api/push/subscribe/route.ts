import { NextRequest, NextResponse } from "next/server";
export const dynamic = "force-dynamic";
import { requireApiSession } from "@/lib/auth";
import { readJsonBody } from "@/lib/api-errors";
import { prisma } from "@/lib/prisma";

function isValidPushEndpoint(endpoint: string): boolean {
  try {
    const parsed = new URL(endpoint);
    return parsed.protocol === "https:";
  } catch {
    return false;
  }
}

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

  if (!endpoint || !p256dh || !authKey || !isValidPushEndpoint(endpoint)) {
    return NextResponse.json(
      { error: "subscription inválida" },
      { status: 400 }
    );
  }

  try {
    let student = null;
    if (typeof studentId === "string" && studentId.trim()) {
      student = await prisma.student.findUnique({
        where: { id: studentId.trim() },
      });
    }

    const data = {
      endpoint,
      p256dh,
      auth: authKey,
      userAgent: req.headers.get("user-agent")?.slice(0, 255) ?? null,
      studentId: student?.id ?? null,
    };

    await prisma.pushSubscription.upsert({
      where: { endpoint },
      create: data,
      update: { ...data, lastUsed: new Date() },
    });

    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: "erro interno" }, { status: 500 });
  }
}
