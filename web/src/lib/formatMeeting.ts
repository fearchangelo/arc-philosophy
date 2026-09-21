// Meeting.time is a plain "HH:MM" (24h) string, in the chapter's own
// timezone - this is a display-only conversion to 12h, not a timezone
// conversion.
export function formatTime12h(time: string): string {
  const [h, m] = time.split(":").map(Number);
  const period = h >= 12 ? "PM" : "AM";
  const hour12 = h % 12 === 0 ? 12 : h % 12;
  return `${hour12}:${String(m).padStart(2, "0")} ${period}`;
}

// "Thu, Sep 24" - for a compact upcoming-meeting row (MeetingLinkRow.tsx).
// Meeting detail/past-meeting pages use their own fuller variants (a long
// weekday and/or year), which don't fit this row's width.
export function formatMeetingDate(date: string): string {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}
