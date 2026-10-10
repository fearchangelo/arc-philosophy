import { locale, t, tn } from "../i18n";
import { weekdayName } from "./formatMeeting";
import type { CancelPattern, HistorySummary, Outcome, RsvpAction, RsvpExport } from "./types";

// Display helpers for the RSVP history screens (RsvpQueue, CheckIn,
// RsvpReport, MemberHistoryModal) - one wording for each outcome and
// record everywhere.

export function outcomeLabel(outcome: Outcome): string {
  return t(`history.outcome.${outcome}`);
}

export function actionLabel(action: RsvpAction): string {
  return t(`history.action.${action}`);
}

/** The colored pill beside a name: the worst thing first. */
export function recordPill(summary: HistorySummary): { tone: string; text: string } {
  if (summary.noShows > 0) {
    return {
      tone: "bad",
      text:
        summary.lateCancels > 0
          ? t("history.record.noShowsAndLate", {
              noShows: summary.noShows,
              late: summary.lateCancels,
            })
          : tn("history.record.noShows", summary.noShows),
    };
  }
  if (summary.lateCancels >= 2) {
    return { tone: "warn", text: tn("history.record.lateCancels", summary.lateCancels) };
  }
  if (summary.total === 0) return { tone: "new", text: t("history.record.new") };
  return {
    tone: summary.lateCancels > 0 ? "warn" : "good",
    text: t("history.record.kept", { kept: summary.kept, total: summary.total }),
  };
}

/** "Fri evening, ~17h before" */
export function patternText(pattern: CancelPattern): string {
  return t("history.pattern", {
    weekday: weekdayName(pattern.weekday),
    part: t(`history.partOfDay.${pattern.partOfDay}`),
    hours: pattern.avgHoursBefore,
  });
}

/** "16h before" / "3 days before" */
export function leadText(hoursBefore: number | null): string {
  if (hoursBefore === null) return "";
  if (hoursBefore < 48)
    return t("history.hoursBefore", { hours: Math.max(0, Math.round(hoursBefore)) });
  return t("history.daysBefore", { days: Math.round(hoursBefore / 24) });
}

/** An ISO timestamp in the group's timezone: "Sep 21, 10:02 AM". */
export function formatStamp(iso: string, timeZone?: string): string {
  if (!iso) return "";
  return new Date(iso).toLocaleString(locale(), {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone,
  });
}

// "2026-10-09 21:14" in the group's timezone - sortable in a spreadsheet.
function csvStamp(iso: string | null, timeZone: string): string {
  if (!iso) return "";
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(iso));
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")} ${get("hour")}:${get("minute")}`;
}

function csvCell(value: string | number | boolean | null | undefined): string {
  const text = value === null || value === undefined ? "" : String(value);
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function toCsv(rows: Array<Array<string | number | boolean | null | undefined>>): string {
  return rows.map((r) => r.map(csvCell).join(",")).join("\n") + "\n";
}

/** "events": one row per RSVP change; "meetings": one per member per meeting. */
export function buildCsv(data: RsvpExport, format: "events" | "meetings"): string {
  if (format === "events") {
    return toCsv([
      ["member", "meeting", "action", "at", "hours_before", "late"],
      ...data.events.map((e) => [
        e.userName,
        e.date,
        e.action,
        csvStamp(e.at, data.timeZone),
        e.hoursBefore,
        e.action === "cancelled" ? Boolean(e.late) : "",
      ]),
    ]);
  }
  return toCsv([
    ["member", "meeting", "start", "first_rsvp", "cancelled_at", "hours_before", "outcome"],
    ...data.rows.map((r) => [
      r.userName,
      r.date,
      r.time,
      csvStamp(r.firstRsvpAt, data.timeZone),
      csvStamp(r.cancelledAt, data.timeZone),
      r.hoursBefore,
      r.outcome,
    ]),
  ]);
}
