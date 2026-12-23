/**
 * Operational hours for checkout gating.
 * Default format: "Mo-Su 17:00-23:00" (same as SITE.openingHours / schema.org).
 * Manual override via site_content ops.cerrado = "1".
 */

const DAY_MAP: Record<string, number> = {
  Su: 0,
  Mo: 1,
  Tu: 2,
  We: 3,
  Th: 4,
  Fr: 5,
  Sa: 6,
};

export const DAY_OPTIONS = [
  { code: "Mo", label: "Lun" },
  { code: "Tu", label: "Mar" },
  { code: "We", label: "Mié" },
  { code: "Th", label: "Jue" },
  { code: "Fr", label: "Vie" },
  { code: "Sa", label: "Sáb" },
  { code: "Su", label: "Dom" },
] as const;

export type DayCode = (typeof DAY_OPTIONS)[number]["code"];

export type OpeningHoursParts = {
  startDay: DayCode;
  endDay: DayCode;
  openTime: string; // "HH:MM"
  closeTime: string; // "HH:MM"
};

/** Extract editable UI parts from "Mo-Su 17:00-23:00". Returns null if invalid. */
export function parseOpeningHoursParts(raw: string): OpeningHoursParts | null {
  const m = raw.trim().match(/^([A-Za-z]{2})-([A-Za-z]{2})\s+(\d{1,2}):(\d{2})-(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  if (DAY_MAP[m[1]] === undefined || DAY_MAP[m[2]] === undefined) return null;
  const openH = Number(m[3]);
  const openM = Number(m[4]);
  const closeH = Number(m[5]);
  const closeM = Number(m[6]);
  if (openH > 23 || closeH > 23 || openM > 59 || closeM > 59) return null;
  const pad = (n: number) => String(n).padStart(2, "0");
  return {
    startDay: m[1] as DayCode,
    endDay: m[2] as DayCode,
    openTime: `${pad(openH)}:${pad(openM)}`,
    closeTime: `${pad(closeH)}:${pad(closeM)}`,
  };
}

/** Format editable UI parts back to "Mo-Su 17:00-23:00". */
export function formatOpeningHours(parts: OpeningHoursParts): string {
  return `${parts.startDay}-${parts.endDay} ${parts.openTime}-${parts.closeTime}`;
}

const DAY_LABEL: Record<DayCode, string> = {
  Mo: "lun",
  Tu: "mar",
  We: "mié",
  Th: "jue",
  Fr: "vie",
  Sa: "sáb",
  Su: "dom",
};

/** Customer-facing hours, e.g. "todos los días, 17:00–23:00". */
export function formatHoursForCustomer(raw: string): string {
  const parts = parseOpeningHoursParts(raw);
  if (!parts) return raw;
  const days =
    parts.startDay === "Mo" && parts.endDay === "Su"
      ? "todos los días"
      : `${DAY_LABEL[parts.startDay]} a ${DAY_LABEL[parts.endDay]}`;
  return `${days}, ${parts.openTime}–${parts.closeTime}`;
}

export type HoursParsed = {
  days: Set<number>;
  openMin: number; // minutes from midnight
  closeMin: number;
};

/** Parse "Mo-Su 17:00-23:00" or "Mo-Fr 11:00-15:00". Returns null if unparseable. */
export function parseOpeningHours(raw: string): HoursParsed | null {
  const m = raw.trim().match(/^([A-Za-z]{2})-([A-Za-z]{2})\s+(\d{1,2}):(\d{2})-(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  const startDay = DAY_MAP[m[1]];
  const endDay = DAY_MAP[m[2]];
  if (startDay === undefined || endDay === undefined) return null;
  const openH = Number(m[3]);
  const openM = Number(m[4]);
  const closeH = Number(m[5]);
  const closeM = Number(m[6]);
  if (openH > 23 || closeH > 23 || openM > 59 || closeM > 59) return null;
  const openMin = openH * 60 + openM;
  const closeMin = closeH * 60 + closeM;
  if (!Number.isFinite(openMin) || !Number.isFinite(closeMin)) return null;

  const days = new Set<number>();
  if (startDay <= endDay) {
    for (let d = startDay; d <= endDay; d++) days.add(d);
  } else {
    for (let d = startDay; d <= 6; d++) days.add(d);
    for (let d = 0; d <= endDay; d++) days.add(d);
  }
  return { days, openMin, closeMin };
}

export type OpenStatus = {
  open: boolean;
  reason?: "closed_manual" | "outside_hours" | "bad_config";
  label: string;
  hoursRaw: string;
};

function caracasNowParts(now = new Date()): { day: number; minutes: number } {
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Caracas",
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  const parts = fmt.formatToParts(now);
  const weekday = parts.find((p) => p.type === "weekday")?.value || "";
  const hour = Number(parts.find((p) => p.type === "hour")?.value || 0) % 24;
  const minute = Number(parts.find((p) => p.type === "minute")?.value || 0);
  const dayMap: Record<string, number> = {
    Sun: 0,
    Mon: 1,
    Tue: 2,
    Wed: 3,
    Thu: 4,
    Fri: 5,
    Sat: 6,
  };
  return { day: dayMap[weekday] ?? now.getDay(), minutes: hour * 60 + minute };
}

/**
 * Decide if the shop accepts orders right now.
 * @param hoursRaw e.g. content["ops.horario"] || SITE.openingHours
 * @param cerradoManual content["ops.cerrado"] === "1"
 */
export function getOpenStatus(
  hoursRaw: string,
  cerradoManual: boolean,
  now = new Date(),
): OpenStatus {
  if (cerradoManual) {
    return {
      open: false,
      reason: "closed_manual",
      label: "Cerrado temporalmente",
      hoursRaw,
    };
  }
  const parsed = parseOpeningHours(hoursRaw);
  if (!parsed) {
    // Fail open if config is broken — don't block the whole business
    return { open: true, reason: "bad_config", label: "Abierto", hoursRaw };
  }
  const { day, minutes } = caracasNowParts(now);
  const isOvernight = parsed.openMin > parsed.closeMin;
  if (isOvernight) {
    const prevDay = (day + 6) % 7;
    const inEvening = parsed.days.has(day) && minutes >= parsed.openMin;
    const inAfterMidnight = parsed.days.has(prevDay) && minutes < parsed.closeMin;
    if (!inEvening && !inAfterMidnight) {
      return {
        open: false,
        reason: "outside_hours",
        label: parsed.days.has(day) ? "Fuera de horario" : "Cerrado hoy",
        hoursRaw,
      };
    }
    return { open: true, label: "Abierto", hoursRaw };
  }
  if (!parsed.days.has(day)) {
    return { open: false, reason: "outside_hours", label: "Cerrado hoy", hoursRaw };
  }
  const inWindow = minutes >= parsed.openMin && minutes < parsed.closeMin;
  if (!inWindow) {
    return { open: false, reason: "outside_hours", label: "Fuera de horario", hoursRaw };
  }
  return { open: true, label: "Abierto", hoursRaw };
}
