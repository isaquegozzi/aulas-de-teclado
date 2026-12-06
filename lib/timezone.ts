export const DEFAULT_TIMEZONE = "America/Sao_Paulo";

const DATE_KEY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MONTH_KEY_RE = /^(\d{4})-(0[1-9]|1[0-2])$/;
const DATETIME_INPUT_RE =
  /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?(?:\.(\d{1,9}))?(Z|z|[+-]\d{2}:\d{2})?$/;

export type ZonedDateParts = {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
};

export type ParsedDateTimeResult =
  | { ok: true; date: Date; iso: string }
  | { ok: false; error: string };

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function toValidDate(date: Date | string): Date | null {
  const d = typeof date === "string" ? new Date(date) : date;
  if (!(d instanceof Date) || Number.isNaN(d.getTime())) {
    return null;
  }
  return d;
}

export function getAppTimeZone(override?: string): string {
  const envZone =
    typeof process !== "undefined"
      ? process.env.APP_TIMEZONE || process.env.NEXT_PUBLIC_APP_TIMEZONE
      : undefined;
  const candidate = (override ?? envZone ?? DEFAULT_TIMEZONE).trim();
  if (!candidate) return DEFAULT_TIMEZONE;

  try {
    new Intl.DateTimeFormat("en-US", { timeZone: candidate });
    return candidate;
  } catch {
    return DEFAULT_TIMEZONE;
  }
}

export function isValidCalendarDate(
  year: number,
  month: number,
  day: number
): boolean {
  if (
    !Number.isInteger(year) ||
    !Number.isInteger(month) ||
    !Number.isInteger(day)
  ) {
    return false;
  }
  if (year < 1000 || year > 9999 || month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const probe = new Date(Date.UTC(year, month - 1, day));
  return (
    probe.getUTCFullYear() === year &&
    probe.getUTCMonth() === month - 1 &&
    probe.getUTCDate() === day
  );
}

export function getDatePartsInTimeZone(
  date: Date | string,
  timeZone = getAppTimeZone()
): ZonedDateParts {
  const d = toValidDate(date);
  if (!d) {
    throw new RangeError("Data inválida");
  }
  const resolvedTz = getAppTimeZone(timeZone);
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: resolvedTz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(d);

  const byType: Record<string, string> = {};
  for (const part of parts) {
    if (part.type !== "literal") {
      byType[part.type] = part.value;
    }
  }

  const rawHour = Number(byType.hour);
  return {
    year: Number(byType.year),
    month: Number(byType.month),
    day: Number(byType.day),
    hour: rawHour === 24 ? 0 : rawHour,
    minute: Number(byType.minute),
    second: Number(byType.second),
  };
}

function getTimeZoneOffsetMs(utcMs: number, timeZone: string): number {
  const parts = getDatePartsInTimeZone(new Date(utcMs), timeZone);
  const asUtc = Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
    parts.second,
    0
  );
  const utcSeconds = Math.floor(utcMs / 1000) * 1000;
  return asUtc - utcSeconds;
}

export function zonedWallTimeToUtc(
  year: number,
  month: number,
  day: number,
  hour = 0,
  minute = 0,
  second = 0,
  ms = 0,
  timeZone = getAppTimeZone()
): Date {
  const resolvedTz = getAppTimeZone(timeZone);
  const wallAsUtc = Date.UTC(year, month - 1, day, hour, minute, second, ms);
  const offset1 = getTimeZoneOffsetMs(wallAsUtc, resolvedTz);
  const guess1 = wallAsUtc - offset1;
  const offset2 = getTimeZoneOffsetMs(guess1, resolvedTz);
  const finalMs = offset1 === offset2 ? guess1 : wallAsUtc - offset2;
  return new Date(finalMs);
}

export function formatDateKeyInTimeZone(
  date: Date | string,
  timeZone = getAppTimeZone()
): string {
  const d = toValidDate(date);
  if (!d) return "";
  const { year, month, day } = getDatePartsInTimeZone(d, timeZone);
  return `${year}-${pad2(month)}-${pad2(day)}`;
}

export function formatMonthKeyInTimeZone(
  date: Date | string,
  timeZone = getAppTimeZone()
): string {
  const d = toValidDate(date);
  if (!d) return "";
  const { year, month } = getDatePartsInTimeZone(d, timeZone);
  return `${year}-${pad2(month)}`;
}

export function formatDateTimeLocalInTimeZone(
  date: Date | string,
  timeZone = getAppTimeZone()
): string {
  const d = toValidDate(date);
  if (!d) return "";
  const { year, month, day, hour, minute } = getDatePartsInTimeZone(d, timeZone);
  return `${year}-${pad2(month)}-${pad2(day)}T${pad2(hour)}:${pad2(minute)}`;
}

export function getDateKeyBoundsInTimeZone(
  dateKey: string,
  timeZone = getAppTimeZone()
): { start: Date; end: Date } | null {
  const match = DATE_KEY_RE.exec(dateKey.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (!isValidCalendarDate(year, month, day)) return null;

  const resolvedTz = getAppTimeZone(timeZone);
  return {
    start: zonedWallTimeToUtc(year, month, day, 0, 0, 0, 0, resolvedTz),
    end: zonedWallTimeToUtc(year, month, day, 23, 59, 59, 999, resolvedTz),
  };
}

export function getDayBoundsInTimeZone(
  date: Date | string = new Date(),
  timeZone = getAppTimeZone()
): { start: Date; end: Date; dateKey: string } {
  const resolvedTz = getAppTimeZone(timeZone);
  const dateKey = formatDateKeyInTimeZone(date, resolvedTz);
  if (!dateKey) {
    throw new RangeError("Data inválida");
  }
  const bounds = getDateKeyBoundsInTimeZone(dateKey, resolvedTz)!;
  return { ...bounds, dateKey };
}

export function getMonthBoundsInTimeZone(
  monthKey: string,
  timeZone = getAppTimeZone()
): { start: Date; end: Date } | null {
  const match = MONTH_KEY_RE.exec(monthKey.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const resolvedTz = getAppTimeZone(timeZone);

  return {
    start: zonedWallTimeToUtc(year, month, 1, 0, 0, 0, 0, resolvedTz),
    end: zonedWallTimeToUtc(year, month, lastDay, 23, 59, 59, 999, resolvedTz),
  };
}

export function addCalendarDaysToKey(dateKey: string, days: number): string {
  const match = DATE_KEY_RE.exec(dateKey.trim());
  if (!match) {
    throw new RangeError(`Chave de data inválida: ${dateKey}`);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (!isValidCalendarDate(year, month, day)) {
    throw new RangeError(`Data de calendário inválida: ${dateKey}`);
  }
  const shifted = new Date(Date.UTC(year, month - 1, day + days));
  return `${shifted.getUTCFullYear()}-${pad2(shifted.getUTCMonth() + 1)}-${pad2(
    shifted.getUTCDate()
  )}`;
}

export function getWeekdayFromDateKey(dateKey: string): number {
  const match = DATE_KEY_RE.exec(dateKey.trim());
  if (!match) return 0;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}

export function getWeekStartDateKey(
  now: Date = new Date(),
  timeZone = getAppTimeZone()
): string {
  const todayKey = formatDateKeyInTimeZone(now, timeZone);
  const weekday = getWeekdayFromDateKey(todayKey);
  return addCalendarDaysToKey(todayKey, -weekday);
}

export function getTomorrowBoundsInTimeZone(
  now: Date = new Date(),
  timeZone = getAppTimeZone()
): { start: Date; end: Date; dateKey: string } {
  const resolvedTz = getAppTimeZone(timeZone);
  const todayKey = formatDateKeyInTimeZone(now, resolvedTz);
  const tomorrowKey = addCalendarDaysToKey(todayKey, 1);
  const bounds = getDateKeyBoundsInTimeZone(tomorrowKey, resolvedTz)!;
  return { ...bounds, dateKey: tomorrowKey };
}

export function formatDateKeyPtBr(
  dateKey: string,
  options: Intl.DateTimeFormatOptions
): string {
  const match = DATE_KEY_RE.exec(dateKey.trim());
  if (!match) return dateKey;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const noonUtc = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
  return new Intl.DateTimeFormat("pt-BR", {
    ...options,
    timeZone: "UTC",
  }).format(noonUtc);
}

export function groupLessonsByDateKey<T extends { date: string | Date }>(
  lessons: T[],
  timeZone = getAppTimeZone()
): Map<string, T[]> {
  const resolvedTz = getAppTimeZone(timeZone);
  const map = new Map<string, T[]>();
  for (const lesson of lessons) {
    const key = formatDateKeyInTimeZone(lesson.date, resolvedTz);
    if (!key) continue;
    const list = map.get(key);
    if (list) {
      list.push(lesson);
    } else {
      map.set(key, [lesson]);
    }
  }
  for (const list of map.values()) {
    list.sort(
      (a, b) => new Date(a.date).getTime() - new Date(b.date).getTime()
    );
  }
  return map;
}

export function filterLessonsByMonthKey<T extends { date: string | Date }>(
  lessons: T[],
  month: string,
  timeZone = getAppTimeZone()
): T[] {
  const resolvedTz = getAppTimeZone(timeZone);
  return lessons.filter(
    (lesson) => formatMonthKeyInTimeZone(lesson.date, resolvedTz) === month
  );
}

export function parseLessonDateTimeInput(
  input: string,
  timeZone = getAppTimeZone()
): ParsedDateTimeResult {
  const trimmed = typeof input === "string" ? input.trim() : "";
  if (!trimmed) {
    return {
      ok: false,
      error: "Informe uma data e hora válidas (YYYY-MM-DDTHH:MM).",
    };
  }

  const match = DATETIME_INPUT_RE.exec(trimmed);
  if (!match) {
    return {
      ok: false,
      error:
        "Data e hora inválidas. Use o formato YYYY-MM-DDTHH:MM (ex.: 2026-08-20T14:30).",
    };
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = match[6] ? Number(match[6]) : 0;
  const fraction = match[7] ? match[7].slice(0, 3).padEnd(3, "0") : "000";
  const ms = Number(fraction);
  const tzDesignator = match[8];

  if (
    !isValidCalendarDate(year, month, day) ||
    hour < 0 ||
    hour > 23 ||
    minute < 0 ||
    minute > 59 ||
    second < 0 ||
    second > 59
  ) {
    return {
      ok: false,
      error: "Data ou horário fora do intervalo válido.",
    };
  }

  let date: Date;
  if (tzDesignator) {
    if (tzDesignator !== "Z" && tzDesignator !== "z") {
      const offsetHours = Number(tzDesignator.slice(1, 3));
      const offsetMinutes = Number(tzDesignator.slice(4, 6));
      if (offsetHours > 23 || offsetMinutes > 59) {
        return {
          ok: false,
          error: "Fuso horário inválido na data informada.",
        };
      }
    }
    const isoCandidate = `${match[1]}-${match[2]}-${match[3]}T${match[4]}:${match[5]}:${pad2(
      second
    )}.${fraction}${tzDesignator.toUpperCase()}`;
    date = new Date(isoCandidate);
  } else {
    date = zonedWallTimeToUtc(
      year,
      month,
      day,
      hour,
      minute,
      second,
      ms,
      timeZone
    );
  }

  if (Number.isNaN(date.getTime())) {
    return {
      ok: false,
      error: "Data e hora inválidas.",
    };
  }

  return { ok: true, date, iso: date.toISOString() };
}
