import { describe, expect, it } from "vitest";
import { formatMeetingDate, formatTime12h, weekdayName } from "./formatMeeting";

// The app starts in English (i18n's default); these pin the English forms
// and, more importantly, that the wall-clock time never shifts with the
// machine's own timezone.
describe("formatMeeting (en)", () => {
  it("formats a meeting's HH:MM as a 12-hour clock, unshifted", () => {
    expect(formatTime12h("18:30")).toBe("6:30 PM");
    expect(formatTime12h("00:05")).toBe("12:05 AM");
  });

  it("names the weekday and the short date from a YYYY-MM-DD string", () => {
    expect(weekdayName(0)).toBe("Sunday");
    expect(weekdayName(4)).toBe("Thursday");
    expect(formatMeetingDate("2026-09-24")).toBe("Thu, Sep 24");
  });
});
