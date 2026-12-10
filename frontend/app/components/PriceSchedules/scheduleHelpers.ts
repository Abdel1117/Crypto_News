import type { Currency } from "@/app/context/Curency/CurrencyContext";
import type { PriceSchedule } from "@/app/lib/api/priceSchedules";

/** Indexed like the API's weekday: Monday = 0. */
export const WEEKDAYS = ["lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi", "dimanche"];

const pad = (value: number) => String(value).padStart(2, "0");

/** "Chaque jour à 10:00", "Chaque lundi à 08:30" */
export function describeSchedule(
  schedule: Pick<PriceSchedule, "frequency" | "weekday" | "hour" | "minute">,
): string {
  const when =
    schedule.frequency === "weekly" && schedule.weekday !== null
      ? WEEKDAYS[schedule.weekday]
      : "jour";
  return `Chaque ${when} à ${pad(schedule.hour)}:${pad(schedule.minute)}`;
}

/**
 * The value of a time field ("10:00"). Null for anything else, such as free text
 * typed in a browser that has no time picker.
 */
export function parseTime(value: string): { hour: number; minute: number } | null {
  const match = /^(\d{2}):(\d{2})$/.exec(value);
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour > 23 || minute > 59) return null;
  return { hour, minute };
}

/** The browser's time zone, e.g. "Europe/Paris". */
export function browserTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
}

const DATE_TIME: Intl.DateTimeFormatOptions = {
  weekday: "short",
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
};

/**
 * "ven. 11 déc., 10:00", in the given time zone rather than the browser's. A
 * zone this browser doesn't know (an older browser, say) shows the time in UTC,
 * marked as such, instead of breaking the list.
 */
export function formatInZone(iso: string, timeZone: string): string {
  const date = new Date(iso);
  try {
    return date.toLocaleString("fr-FR", { ...DATE_TIME, timeZone });
  } catch {
    return `${date.toLocaleString("fr-FR", { ...DATE_TIME, timeZone: "UTC" })} UTC`;
  }
}

/** "en euros" */
export function currencyLabel(currency: Currency): string {
  return currency === "eur" ? "en euros" : "en dollars";
}
