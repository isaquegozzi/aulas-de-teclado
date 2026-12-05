import { NextResponse } from "next/server";
export const dynamic = "force-dynamic";
import { requireApiSession } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

export async function GET() {
  const auth = await requireApiSession();
  if (auth.response) return auth.response;

  const subs = await prisma.pushSubscription.findMany({
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      endpoint: true,
      userAgent: true,
      createdAt: true,
      lastUsed: true,
      student: {
        select: {
          id: true,
          name: true,
          color: true,
        },
      },
    },
  });
  return NextResponse.json(subs);
}
