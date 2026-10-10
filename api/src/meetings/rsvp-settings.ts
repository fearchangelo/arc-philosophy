import { zonedTimeToUtc } from "../lib/timezone.js";
import type { RecurrenceRule, RsvpSettings } from "../types.js";

// Everything off - a meeting behaves exactly as it always has (unlimited
// spots, no waitlist, RSVPs open until it starts, no check-in) unless a
// Facilitator turns something on, for one meeting (EditMeeting.tsx) or a
// whole series (the recurrence rule).
export const DEFAULT_RSVP_SETTINGS: RsvpSettings = {
  capacity: null,
  waitlist: false,
  autoPromote: false,
  closeHoursBefore: null,
  lateCancelHours: 24,
  checkIn: false,
};

// A meeting's own settings win; a recurring occurrence without any falls
// back to its series' - resolved on every read rather than copied when the
// occurrence materializes, so changing the series still reaches meetings
// someone already RSVP'd to (which materializes them).
export function effectiveRsvpSettings(
  meeting: { source: string; rsvpSettings?: RsvpSettings | null },
  rule?: Pick<RecurrenceRule, "rsvpSettings"> | null,
): RsvpSettings {
  const own = meeting.rsvpSettings;
  if (own) return { ...DEFAULT_RSVP_SETTINGS, ...own };
  if (meeting.source === "recurring" && rule?.rsvpSettings) {
    return { ...DEFAULT_RSVP_SETTINGS, ...rule.rsvpSettings };
  }
  return DEFAULT_RSVP_SETTINGS;
}

function optionalWholeNumber(value: unknown, field: string, max: number): number | null {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1 || n > max) {
    throw new Error(`${field} must be a whole number from 1 to ${max}`);
  }
  return n;
}

// Validates a request body's `rsvpSettings` - throws (mapped to 400 by the
// handler) on anything out of range. A waitlist only means something with
// a capacity, and auto-promotion only with a waitlist, so those are
// switched off rather than stored in a state nothing reads.
export function parseRsvpSettings(input: unknown): RsvpSettings {
  if (!input || typeof input !== "object") throw new Error("rsvpSettings must be an object");
  const b = input as Record<string, unknown>;
  const capacity = optionalWholeNumber(b.capacity, "capacity", 999);
  const waitlist = capacity !== null && b.waitlist === true;
  return {
    capacity,
    waitlist,
    autoPromote: waitlist && b.autoPromote === true,
    closeHoursBefore: optionalWholeNumber(b.closeHoursBefore, "closeHoursBefore", 168),
    lateCancelHours:
      optionalWholeNumber(b.lateCancelHours, "lateCancelHours", 168) ??
      DEFAULT_RSVP_SETTINGS.lateCancelHours,
    checkIn: b.checkIn === true,
  };
}

/** Hours from `at` until the meeting starts (negative once it has). */
export function hoursBeforeStart(
  date: string,
  time: string,
  timeZone: string,
  at = new Date(),
): number {
  const startMs = zonedTimeToUtc(date, time, timeZone).getTime();
  return Math.round(((startMs - at.getTime()) / (60 * 60 * 1000)) * 10) / 10;
}

export function rsvpsClosed(
  settings: RsvpSettings,
  date: string,
  time: string,
  timeZone: string,
  now = new Date(),
): boolean {
  if (settings.closeHoursBefore === null) return false;
  return hoursBeforeStart(date, time, timeZone, now) < settings.closeHoursBefore;
}
