import { createHash, timingSafeEqual } from "crypto";
import { NextRequest, NextResponse } from "next/server";
export const dynamic = "force-dynamic";
import { prisma } from "@/lib/prisma";
import { sendPushToStudent } from "@/lib/push";
import { formatTime } from "@/lib/format";
import { getAppTimeZone, getTomorrowBoundsInTimeZone } from "@/lib/timezone";

export const runtime = "nodejs";

function safeSecretEqual(provided: string, expected: string): boolean {
  const providedDigest = createHash("sha256").update(provided).digest();
  const expectedDigest = createHash("sha256").update(expected).digest();
  return timingSafeEqual(providedDigest, expectedDigest);
}

export async function GET(req: NextRequest) {
  const cronSecret = process.env.CRON_SECRET?.trim();
  if (!cronSecret) {
    return NextResponse.json(
      { error: "CRON_SECRET não configurado" },
      { status: 503 }
    );
  }

  const auth = req.headers.get("authorization");
  if (!auth?.startsWith("Bearer ")) {
    return NextResponse.json({ error: "Não autorizado" }, { status: 401 });
  }

  const token = auth.slice("Bearer ".length);
  if (!token || !safeSecretEqual(token, cronSecret)) {
    return NextResponse.json({ error: "Não autorizado" }, { status: 401 });
  }

  const now = new Date();
  const timeZone = getAppTimeZone();
  const { start, end } = getTomorrowBoundsInTimeZone(now, timeZone);

  const lessons = await prisma.lesson.findMany({
    where: {
      status: { in: ["AGENDADA", "REPOSICAO"] },
      date: { gte: start, lte: end },
      student: { active: true },
    },
    include: { student: true },
  });

  let sent = 0;
  const errors: string[] = [];

  for (const lesson of lessons) {
    const res = await sendPushToStudent(lesson.studentId, {
      title: `Lembrete de aula - ${lesson.student.name}`,
      body: `Você tem aula de teclado amanhã às ${formatTime(lesson.date, timeZone)}.`,
      url: "/",
      tag: `aula-${lesson.id}`,
    });
    if (res.sent > 0) sent += res.sent;
    else if (res.total === 0)
      errors.push(`${lesson.student.name}: sem inscrição push`);
  }

  return NextResponse.json({
    ok: true,
    lessonsChecked: lessons.length,
    notificationsSent: sent,
    notes: errors.slice(0, 10),
  });
}
