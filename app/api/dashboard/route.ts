import { NextRequest, NextResponse } from "next/server";
export const dynamic = "force-dynamic";
import { requireApiSession } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import {
  formatMonthKeyInTimeZone,
  getAppTimeZone,
  getDayBoundsInTimeZone,
  getMonthBoundsInTimeZone,
} from "@/lib/timezone";

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

export async function GET(req: NextRequest) {
  const auth = await requireApiSession();
  if (auth.response) return auth.response;

  const url = new URL(req.url);
  const month = url.searchParams.get("month"); // YYYY-MM
  if (month && !MONTH_RE.test(month)) {
    return NextResponse.json(
      { error: "Parâmetro 'month' inválido (use YYYY-MM)" },
      { status: 400 }
    );
  }

  const now = new Date();
  const timeZone = getAppTimeZone();
  const { start: today, end: todayEnd } = getDayBoundsInTimeZone(now, timeZone);

  const resolvedMonth = month ?? formatMonthKeyInTimeZone(now, timeZone);
  const monthBounds = getMonthBoundsInTimeZone(resolvedMonth, timeZone);
  if (!monthBounds) {
    return NextResponse.json(
      { error: "Parâmetro 'month' inválido (use YYYY-MM)" },
      { status: 400 }
    );
  }
  const { start: monthStart, end: monthEnd } = monthBounds;

  const [
    totalStudents,
    activeStudents,
    upcomingLessons,
    todayLessons,
    monthLessons,
    outstandingCredits,
  ] = await Promise.all([
    prisma.student.count(),
    prisma.student.count({ where: { active: true } }),
    prisma.lesson.findMany({
      where: {
        status: { in: ["AGENDADA", "REPOSICAO"] },
        date: { gte: today },
      },
      orderBy: { date: "asc" },
      take: 5,
      include: { student: true },
    }),
    prisma.lesson.findMany({
      where: {
        date: { gte: today, lte: todayEnd },
        status: { in: ["AGENDADA", "REPOSICAO", "CONCLUIDA"] },
      },
      orderBy: { date: "asc" },
      include: { student: true },
    }),
    prisma.lesson.findMany({
      where: { date: { gte: monthStart, lte: monthEnd } },
      include: { student: true },
    }),
    prisma.makeUpCredit.count({
      where: { used: false, student: { active: true } },
    }),
  ]);

  const monthlyRevenue = monthLessons
    .filter((l) => l.paid)
    .reduce((acc, l) => acc + l.value, 0);

  const monthlyPending = monthLessons
    .filter((l) => !l.paid && l.status !== "CANCELADA" && l.status !== "FALTA")
    .reduce((acc, l) => acc + l.value, 0);

  return NextResponse.json({
    totalStudents,
    activeStudents,
    upcomingLessons,
    todayLessons,
    monthlyRevenue,
    monthlyPending,
    outstandingCredits,
    monthLabel: resolvedMonth,
  });
}
