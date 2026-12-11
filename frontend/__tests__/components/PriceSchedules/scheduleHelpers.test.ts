import { afterEach, describe, expect, it, vi } from "vitest";
import {
  browserTimeZone,
  currencyLabel,
  describeSchedule,
  formatInZone,
  parseTime,
} from "@/app/components/PriceSchedules/scheduleHelpers";

// French date formatting uses non-breaking spaces: compare with plain ones.
const plain = (text: string) => text.replace(/[  ]/g, " ");

afterEach(() => {
  vi.restoreAllMocks();
});

describe("describeSchedule", () => {
  it("describes a daily schedule", () => {
    expect(describeSchedule({ frequency: "daily", weekday: null, hour: 10, minute: 0 })).toBe(
      "Chaque jour à 10:00",
    );
  });

  it("names the day of a weekly schedule, Monday being 0", () => {
    expect(describeSchedule({ frequency: "weekly", weekday: 0, hour: 8, minute: 30 })).toBe(
      "Chaque lundi à 08:30",
    );
    expect(describeSchedule({ frequency: "weekly", weekday: 6, hour: 0, minute: 5 })).toBe(
      "Chaque dimanche à 00:05",
    );
  });
});

describe("parseTime", () => {
  it("reads the value of a time field", () => {
    expect(parseTime("10:00")).toEqual({ hour: 10, minute: 0 });
    expect(parseTime("08:30")).toEqual({ hour: 8, minute: 30 });
    expect(parseTime("23:59")).toEqual({ hour: 23, minute: 59 });
  });

  it.each(["", "10h", "25:00", "10:60", "1:5", "abc"])("refuses %j", (value) => {
    expect(parseTime(value)).toBeNull();
  });
});

describe("formatInZone", () => {
  it("shows the time in the schedule's own time zone", () => {
    expect(plain(formatInZone("2026-12-11T09:00:00Z", "Europe/Paris"))).toBe("ven. 11 déc., 10:00");
    expect(plain(formatInZone("2026-12-11T09:00:00Z", "America/New_York"))).toBe(
      "ven. 11 déc., 04:00",
    );
  });
});

describe("formatInZone with a zone this browser doesn't know", () => {
  it("falls back to UTC, and says so, instead of breaking the list", () => {
    expect(plain(formatInZone("2026-12-11T09:00:00Z", "Factory"))).toBe("ven. 11 déc., 09:00 UTC");
  });
});

describe("browserTimeZone", () => {
  it("is the browser's time zone", () => {
    vi.spyOn(Intl.DateTimeFormat.prototype, "resolvedOptions").mockReturnValue({
      timeZone: "Asia/Tokyo",
    } as Intl.ResolvedDateTimeFormatOptions);
    expect(browserTimeZone()).toBe("Asia/Tokyo");
  });

  it("falls back to UTC when the browser doesn't say", () => {
    vi.spyOn(Intl.DateTimeFormat.prototype, "resolvedOptions").mockReturnValue({
      timeZone: "",
    } as Intl.ResolvedDateTimeFormatOptions);
    expect(browserTimeZone()).toBe("UTC");
  });
});

describe("currencyLabel", () => {
  it("says which currency the price comes in", () => {
    expect(currencyLabel("eur")).toBe("en euros");
    expect(currencyLabel("usd")).toBe("en dollars");
  });
});
