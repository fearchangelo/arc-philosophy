import { locale } from "../i18n";
// Meeting.time is a plain "HH:MM" (24h) string, in the chapter's own
// timezone - this is a display-only conversion to the app language's own
// clock ("6:30 PM" in English, "18:30" in German), not a timezone
// conversion. Formatted as UTC so the wall-clock time never shifts.
export function formatTime12h(time: string): string {
  const [h, m] = time.split(":").map(Number);
  return new Date(Date.UTC(1970, 0, 1, h, m)).toLocaleTimeString(locale(), {
    hour: "numeric",
    minute: "2-digit",
    timeZone: "UTC",
  });
}

// "Thu, Sep 24" - for a compact upcoming-meeting row (MeetingLinkRow.tsx).
// Meeting detail/past-meeting pages use their own fuller variants (a long
// weekday and/or year), which don't fit this row's width.
export function formatMeetingDate(date: string): string {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString(locale(), {
    weekday: "short",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

// A RecurrenceRule's dayOfWeek (0 = Sunday) as the app language's own
// weekday name - 2023-01-01 was a Sunday.
export function weekdayName(dayOfWeek: number): string {
  return new Date(Date.UTC(2023, 0, 1 + dayOfWeek)).toLocaleDateString(locale(), {
    weekday: "long",
    timeZone: "UTC",
  });
}
