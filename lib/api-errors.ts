import { NextResponse } from "next/server";
import {
  getAppTimeZone,
  getDateKeyBoundsInTimeZone,
  parseLessonDateTimeInput,
} from "@/lib/timezone";

export const VALID_STUDENT_LEVELS = new Set([
  "INICIANTE",
  "INTERMEDIARIO",
  "AVANCADO",
]);

export const VALID_LESSON_STATUSES = new Set([
  "AGENDADA",
  "CONCLUIDA",
  "CANCELADA",
  "REPOSICAO",
  "FALTA",
]);

export const VALID_PAYMENT_STATUSES = new Set([
  "PAGO",
  "PENDENTE",
  "ATRASADO",
]);

export function getPrismaErrorCode(err: unknown): string | null {
  if (
    typeof err === "object" &&
    err !== null &&
    "code" in err &&
    typeof (err as { code?: unknown }).code === "string"
  ) {
    return (err as { code: string }).code;
  }
  return null;
}

export async function readJsonBody<T extends Record<string, unknown>>(
  req: Request
): Promise<
  | { ok: true; data: T }
  | { ok: false; response: NextResponse }
> {
  try {
    const parsed: unknown = await req.json();
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      return {
        ok: false,
        response: NextResponse.json(
          { error: "Corpo JSON inválido" },
          { status: 400 }
        ),
      };
    }
    return { ok: true, data: parsed as T };
  } catch {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Corpo JSON inválido" },
        { status: 400 }
      ),
    };
  }
}

const DATE_ONLY_RE = /^\d{4}-\d{2}-\d{2}$/;

export function parseDateParam(
  value: string,
  timeZone = getAppTimeZone()
): Date | null {
  const trimmed = value.trim();
  if (!trimmed) return null;

  if (DATE_ONLY_RE.test(trimmed)) {
    return getDateKeyBoundsInTimeZone(trimmed, timeZone)?.start ?? null;
  }

  const parsed = parseLessonDateTimeInput(trimmed, timeZone);
  return parsed.ok ? parsed.date : null;
}
