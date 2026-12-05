import { NextRequest, NextResponse } from "next/server";
export const dynamic = "force-dynamic";
import { requireApiSession } from "@/lib/auth";
import { readJsonBody } from "@/lib/api-errors";
import { prisma } from "@/lib/prisma";

export async function POST(req: NextRequest) {
  const auth = await requireApiSession();
  if (auth.response) return auth.response;

  const parsed = await readJsonBody<{ endpoint?: unknown }>(req);
  if (!parsed.ok) return parsed.response;

  const endpoint =
    typeof parsed.data.endpoint === "string"
      ? parsed.data.endpoint.trim()
      : "";
  if (!endpoint) {
    return NextResponse.json({ error: "endpoint ausente" }, { status: 400 });
  }

  try {
    await prisma.pushSubscription.deleteMany({ where: { endpoint } });
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: "erro interno" }, { status: 500 });
  }
}
