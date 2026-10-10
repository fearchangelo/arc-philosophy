import { outcomeLabel, recordPill } from "../lib/rsvpHistory";
import { formatMeetingDate } from "../lib/formatMeeting";
import type { HistorySummary, Outcome } from "../lib/types";
import { t } from "../i18n";

// One square per past meeting, oldest first (RsvpQueue, RsvpReport) -
// each with its date and outcome as a tooltip and accessible name.
export function HistoryStrip({ outcomes, dates }: { outcomes: Outcome[]; dates: string[] }) {
  return (
    <span className="history-strip">
      {outcomes.map((o, i) => {
        const label = `${dates[i] ? formatMeetingDate(dates[i]) : ""}: ${outcomeLabel(o)}`;
        return (
          <span key={i} className={`history-cell ${o}`} title={label} aria-label={label} role="img">
            {o === "no_show" ? "×" : ""}
          </span>
        );
      })}
    </span>
  );
}

export function HistoryLegend() {
  const items: Outcome[] = ["came", "rsvped", "late_cancel", "no_show", "cancelled", "none"];
  return (
    <div className="history-legend">
      <strong style={{ color: "var(--ink)" }}>{t("history.legendTitle")}</strong>
      {items.map((o) => (
        <span key={o}>
          <span className={`history-cell ${o}`} aria-hidden="true">
            {o === "no_show" ? "×" : ""}
          </span>
          {outcomeLabel(o)}
        </span>
      ))}
    </div>
  );
}

export function RecordPill({ summary }: { summary: HistorySummary }) {
  const { tone, text } = recordPill(summary);
  return <span className={`record-pill ${tone}`}>{text}</span>;
}
