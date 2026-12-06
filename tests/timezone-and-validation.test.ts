import { afterEach, describe, expect, it, vi } from "vitest";
import { formatDate, formatDateTime, formatTime, monthKey } from "@/lib/format";
import {
  DEFAULT_TIMEZONE,
  addCalendarDaysToKey,
  filterLessonsByMonthKey,
  formatDateKeyInTimeZone,
  formatDateTimeLocalInTimeZone,
  formatMonthKeyInTimeZone,
  getAppTimeZone,
  getDateKeyBoundsInTimeZone,
  getMonthBoundsInTimeZone,
  getTomorrowBoundsInTimeZone,
  groupLessonsByDateKey,
  parseLessonDateTimeInput,
} from "@/lib/timezone";

describe("America/Sao_Paulo (UTC-3) timezone grouping, formatting & boundaries", () => {
  const originalEnv = { ...process.env };

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  it("keeps a 22:30 BRT lesson on month-end (2026-04-01T01:30:00Z) in 2026-03-31 and 2026-03", () => {
    delete process.env.APP_TIMEZONE;
    const lateMonthEndIso = "2026-04-01T01:30:00.000Z"; // 2026-03-31 22:30 -03:00

    expect(formatDateKeyInTimeZone(lateMonthEndIso)).toBe("2026-03-31");
    expect(formatMonthKeyInTimeZone(lateMonthEndIso)).toBe("2026-03");
    expect(monthKey(lateMonthEndIso)).toBe("2026-03");
    expect(formatDateTimeLocalInTimeZone(lateMonthEndIso)).toBe(
      "2026-03-31T22:30"
    );
    expect(formatDate(lateMonthEndIso)).toBe("31/03/2026");
    expect(formatTime(lateMonthEndIso)).toBe("22:30");
    expect(formatDateTime(lateMonthEndIso)).toContain("31/03");
    expect(formatDateTime(lateMonthEndIso)).toContain("22:30");
  });

  it("groups agenda lessons and filters finance lessons without UTC next-day/next-month drift", () => {
    const lessons = [
      { id: "early", date: "2026-03-31T13:00:00.000Z" }, // 2026-03-31 10:00 BRT
      { id: "late-march", date: "2026-04-01T01:30:00.000Z" }, // 2026-03-31 22:30 BRT
      { id: "april-start", date: "2026-04-01T03:00:00.000Z" }, // 2026-04-01 00:00 BRT
      { id: "year-end", date: "2027-01-01T02:45:00.000Z" }, // 2026-12-31 23:45 BRT
    ];

    const grouped = groupLessonsByDateKey(lessons, "America/Sao_Paulo");
    expect(grouped.get("2026-03-31")?.map((l) => l.id)).toEqual([
      "early",
      "late-march",
    ]);
    expect(grouped.get("2026-04-01")?.map((l) => l.id)).toEqual([
      "april-start",
    ]);
    expect(grouped.get("2026-12-31")?.map((l) => l.id)).toEqual(["year-end"]);
    expect(grouped.has("2027-01-01")).toBe(false);

    expect(
      filterLessonsByMonthKey(lessons, "2026-03", "America/Sao_Paulo").map(
        (l) => l.id
      )
    ).toEqual(["early", "late-march"]);
    expect(
      filterLessonsByMonthKey(lessons, "2026-04", "America/Sao_Paulo").map(
        (l) => l.id
      )
    ).toEqual(["april-start"]);
    expect(
      filterLessonsByMonthKey(lessons, "2026-12", "America/Sao_Paulo").map(
        (l) => l.id
      )
    ).toEqual(["year-end"]);
  });

  it("computes exact UTC bounds for day, month, and tomorrow windows in APP_TIMEZONE", () => {
    const dayBounds = getDateKeyBoundsInTimeZone(
      "2026-03-31",
      "America/Sao_Paulo"
    );
    expect(dayBounds?.start.toISOString()).toBe("2026-03-31T03:00:00.000Z");
    expect(dayBounds?.end.toISOString()).toBe("2026-04-01T02:59:59.999Z");

    const monthBounds = getMonthBoundsInTimeZone(
      "2026-03",
      "America/Sao_Paulo"
    );
    expect(monthBounds?.start.toISOString()).toBe("2026-03-01T03:00:00.000Z");
    expect(monthBounds?.end.toISOString()).toBe("2026-04-01T02:59:59.999Z");

    const tomorrowBounds = getTomorrowBoundsInTimeZone(
      new Date("2026-03-31T01:00:00.000Z"), // 2026-03-30 22:00 BRT
      "America/Sao_Paulo"
    );
    expect(tomorrowBounds.dateKey).toBe("2026-03-31");
    expect(tomorrowBounds.start.toISOString()).toBe("2026-03-31T03:00:00.000Z");
    expect(tomorrowBounds.end.toISOString()).toBe("2026-04-01T02:59:59.999Z");

    expect(addCalendarDaysToKey("2026-03-31", 1)).toBe("2026-04-01");
    expect(getDateKeyBoundsInTimeZone("2026-02-31")).toBeNull();
    expect(getMonthBoundsInTimeZone("2026-13")).toBeNull();
  });

  it("uses APP_TIMEZONE / NEXT_PUBLIC_APP_TIMEZONE and forwards APP_TIMEZONE in next.config.mjs", async () => {
    delete process.env.APP_TIMEZONE;
    delete process.env.NEXT_PUBLIC_APP_TIMEZONE;
    expect(getAppTimeZone()).toBe(DEFAULT_TIMEZONE);

    process.env.APP_TIMEZONE = "America/Manaus";
    expect(getAppTimeZone()).toBe("America/Manaus");

    // Simulate client bundle where only NEXT_PUBLIC_APP_TIMEZONE is defined
    delete process.env.APP_TIMEZONE;
    process.env.NEXT_PUBLIC_APP_TIMEZONE = "America/Fortaleza";
    expect(getAppTimeZone()).toBe("America/Fortaleza");

    process.env.APP_TIMEZONE = "Invalid/Timezone_Name";
    expect(getAppTimeZone()).toBe(DEFAULT_TIMEZONE);

    // Verify next.config.mjs forwards APP_TIMEZONE to NEXT_PUBLIC_APP_TIMEZONE
    delete process.env.NEXT_PUBLIC_APP_TIMEZONE;
    process.env.APP_TIMEZONE = "America/Manaus";
    vi.resetModules();
    const configMod = await import("../next.config.mjs");
    expect(configMod.default.env?.NEXT_PUBLIC_APP_TIMEZONE).toBe(
      "America/Manaus"
    );
  });
});

describe("date/time validation for lesson and makeup forms", () => {
  it("parses valid local datetime inputs deterministically in America/Sao_Paulo", () => {
    const res = parseLessonDateTimeInput(
      "2026-03-31T22:30",
      "America/Sao_Paulo"
    );
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.iso).toBe("2026-04-01T01:30:00.000Z");
    }

    const withSpace = parseLessonDateTimeInput(
      "2026-08-20 14:15",
      "America/Sao_Paulo"
    );
    expect(withSpace.ok).toBe(true);
    if (withSpace.ok) {
      expect(withSpace.iso).toBe("2026-08-20T17:15:00.000Z");
    }

    const explicitUtc = parseLessonDateTimeInput("2026-04-01T01:30:00.000Z");
    expect(explicitUtc.ok).toBe(true);
    if (explicitUtc.ok) {
      expect(explicitUtc.iso).toBe("2026-04-01T01:30:00.000Z");
    }

    const leapDay = parseLessonDateTimeInput(
      "2028-02-29T10:00",
      "America/Sao_Paulo"
    );
    expect(leapDay.ok).toBe(true);
  });

  it("rejects empty, malformed, non-ISO, and impossible calendar dates without throwing", () => {
    const invalidInputs = [
      "",
      "   ",
      "amanhã",
      "31/03/2026 22:30",
      "2026-03-31",
      "2026-02-29T10:00", // 2026 is not a leap year
      "2026-02-31T10:00",
      "2026-04-31T10:00",
      "2026-13-01T10:00",
      "2026-08-20T24:00",
      "2026-08-20T14:60",
      "2026-08-20T14:00:00+25:00",
      "not-a-date",
    ];

    for (const input of invalidInputs) {
      const res = parseLessonDateTimeInput(input, "America/Sao_Paulo");
      expect(res.ok, `expected "${input}" to be rejected`).toBe(false);
    }

    // Also verify formatting invalid dates degrades cleanly instead of throwing
    expect(formatDateTimeLocalInTimeZone("invalid-date")).toBe("");
    expect(formatDateKeyInTimeZone("invalid-date")).toBe("");
    expect(formatMonthKeyInTimeZone("invalid-date")).toBe("");
  });
});
