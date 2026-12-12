import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../lib/api";
import { formatMeetingDate, formatTime12h } from "../lib/formatMeeting";
import { actionLabel, formatStamp, leadText, outcomeLabel, patternText } from "../lib/rsvpHistory";
import type { MemberRsvpHistory, Outcome } from "../lib/types";
import { t } from "../i18n";

const OUTCOME_TONE: Partial<Record<Outcome, string>> = {
  came: "good",
  rsvped: "good",
  going: "new",
  late_cancel: "warn",
  no_show: "bad",
};

// One member's RSVP timeline in a group - every Going, cancel, waitlist
// and check-in with its timestamp, plus a private Facilitator note.
// Opened from a name on RsvpQueue.tsx / RsvpReport.tsx.
export function MemberHistoryModal({
  chapterId,
  userId,
  timeZone,
  onClose,
}: {
  chapterId: string;
  userId: string;
  timeZone?: string;
  onClose: () => void;
}) {
  const [data, setData] = useState<MemberRsvpHistory | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [noteStatus, setNoteStatus] = useState<"idle" | "saving" | "saved">("idle");

  useEffect(() => {
    api
      .getMemberRsvpHistory(chapterId, userId)
      .then((d) => {
        setData(d);
        setNote(d.note);
      })
      .catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)));
  }, [chapterId, userId]);

  async function saveNote() {
    setNoteStatus("saving");
    try {
      await api.setMemberNote(chapterId, userId, note);
      setNoteStatus("saved");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setNoteStatus("idle");
    }
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-card large"
        role="dialog"
        aria-modal="true"
        aria-label={data?.userName ?? t("history.title")}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="page-header" style={{ marginBottom: 12 }}>
          <h3 style={{ margin: 0 }}>{data?.userName ?? t("common.loading")}</h3>
          <button className="text-btn" onClick={onClose}>
            {t("common.close")}
          </button>
        </div>
        {error && <p className="error">{error}</p>}
        {data && (
          <>
            <div className="stats" style={{ marginBottom: 12 }}>
              <div className="stat">
                <div className="num">
                  {data.summary.kept} / {data.summary.total}
                </div>
                <div className="label">{t("history.keptRsvps")}</div>
              </div>
              <div className="stat">
                <div className="num">{data.summary.lateCancels}</div>
                <div className="label">{t("history.lateCancels")}</div>
              </div>
              <div className="stat">
                <div className="num">{data.summary.noShows}</div>
                <div className="label">{t("history.noShows")}</div>
              </div>
            </div>
            {data.pattern && (
              <p className="record-pill warn" style={{ whiteSpace: "normal", marginTop: 0 }}>
                {t("history.usuallyCancels", { pattern: patternText(data.pattern) })}
              </p>
            )}

            <Link
              className="btn"
              style={{ marginBottom: 16 }}
              to={`/chapters/${chapterId}/contact?to=${encodeURIComponent(userId)}`}
              onClick={onClose}
            >
              {t("member.message")}
            </Link>

            <div className="form-grid" style={{ maxWidth: "none", marginBottom: 16 }}>
              <label>
                {t("history.privateNote")}
                <textarea
                  rows={2}
                  value={note}
                  placeholder={t("history.notePlaceholder")}
                  onChange={(e) => {
                    setNote(e.target.value);
                    setNoteStatus("idle");
                  }}
                  style={{ fontFamily: "inherit", resize: "vertical" }}
                />
              </label>
              <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
                <button
                  type="button"
                  className="btn outline"
                  onClick={saveNote}
                  disabled={noteStatus === "saving" || note === data.note}
                >
                  {noteStatus === "saving" ? t("common.saving") : t("history.saveNote")}
                </button>
                {noteStatus === "saved" && <span className="hint">{t("common.saved")}</span>}
              </div>
            </div>

            <h4 style={{ margin: "0 0 4px" }}>{t("history.timeline")}</h4>
            {data.timeline.length === 0 && <p className="muted">{t("history.noTimeline")}</p>}
            <ul className="timeline">
              {data.timeline.map((m) => (
                <li key={m.date}>
                  <div className="when">
                    {formatMeetingDate(m.date)}
                    <div className="hint" style={{ fontWeight: 400 }}>
                      {formatTime12h(m.time)}
                    </div>
                  </div>
                  <div className="events">
                    <span
                      className={`record-pill ${OUTCOME_TONE[m.outcome] ?? "new"}`}
                      style={{ alignSelf: "flex-start" }}
                    >
                      {outcomeLabel(m.outcome)}
                    </span>
                    {m.events.map((e) => (
                      <span key={`${e.action}-${e.at}`}>
                        <strong>{actionLabel(e.action)}</strong>{" "}
                        <span className="muted">
                          {formatStamp(e.at, timeZone)}
                          {e.hoursBefore !== null && e.hoursBefore >= 0
                            ? ` · ${leadText(e.hoursBefore)}`
                            : ""}
                        </span>
                      </span>
                    ))}
                  </div>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </div>
  );
}
