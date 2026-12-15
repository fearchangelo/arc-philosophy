import { useRef, useState } from "react";
import { Link } from "react-router-dom";
import { api, uploadPhoto } from "../lib/api";
import { flagForCountryName } from "../lib/countryCodes";
import { formatMeetingDate, formatTime12h } from "../lib/formatMeeting";
import type { PendingReport } from "../lib/types";
import { t } from "../i18n";

// Home.tsx's "Pending reports" row opens this instead of the meeting's
// page - the attendance report (count + photo
// together via PUT .../attendance), laid out as a labelled form for a
// Facilitator catching up on a meeting from the dashboard.
export function PendingReportModal({
  report,
  onClose,
  onSaved,
}: {
  report: PendingReport;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [attendanceCount, setAttendanceCount] = useState(
    // Starts at the RSVP count - usually close, and quicker to adjust.
    String(report.attendanceCount ?? report.rsvpCount),
  );
  const [photoUrl, setPhotoUrl] = useState(report.photoUrl ?? undefined);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const flag = flagForCountryName(report.country);

  async function handlePhotoChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setError(null);
    try {
      const { uploadUrl, photoUrl: newUrl } = await api.getPhotoUploadUrl(
        report.chapterId,
        report.date,
        file.type,
      );
      await uploadPhoto(uploadUrl, file);
      setPhotoUrl(newUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("common.couldNotUploadPhoto"));
    } finally {
      setUploading(false);
    }
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await api.reportAttendance(report.chapterId, report.date, Number(attendanceCount), photoUrl);
      setSaved(true);
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("report.couldNotSave"));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-card"
        role="dialog"
        aria-modal="true"
        aria-label={t("report.title")}
        onClick={(e) => e.stopPropagation()}
      >
        <h3 style={{ margin: "0 0 4px" }}>
          {flag ? `${flag} ` : ""}
          {report.chapterName}
        </h3>
        <p className="hint" style={{ margin: "0 0 18px" }}>
          {formatMeetingDate(report.date)} &middot; {formatTime12h(report.time)}
        </p>

        {saved ? (
          <>
            <p className="modal-message">{t("report.saved")}</p>
            <div className="modal-actions">
              <button className="btn" type="button" onClick={onClose}>
                {t("common.close")}
              </button>
            </div>
          </>
        ) : (
          <form className="form-grid" onSubmit={handleSave}>
            <div className="form-field">
              {t("report.rsvps")}
              <span style={{ fontSize: 15, fontWeight: 400, color: "var(--ink)" }}>
                {report.rsvpCount}
              </span>
            </div>
            <label>
              {t("report.attendance")}
              <input
                inputMode="numeric"
                pattern="[0-9]{1,3}"
                maxLength={3}
                required
                value={attendanceCount}
                onChange={(e) => setAttendanceCount(e.target.value.replace(/\D/g, "").slice(0, 3))}
                style={{ width: 90 }}
              />
            </label>
            {/* Ticking people off by name instead - finishing check-in
                fills in the attendance above. */}
            <div className="form-field">
              {t("checkIn.title")}
              <Link
                className="btn outline"
                to={`/chapters/${report.chapterId}/meetings/${report.date}/check-in`}
                style={{ alignSelf: "flex-start" }}
              >
                {t("rsvpQueue.openCheckIn")}
              </Link>
            </div>
            <div className="form-field">
              {t("newGroup.groupPhotoOptional")}
              <input
                ref={fileInput}
                type="file"
                accept="image/jpeg,image/png"
                onChange={handlePhotoChange}
                style={{ display: "none" }}
              />
              <span style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                {photoUrl && (
                  <img
                    src={photoUrl}
                    alt={t("meeting.groupPhotoAlt")}
                    style={{ maxWidth: 200, borderRadius: "var(--radius-sm)" }}
                  />
                )}
                <button
                  className="btn outline"
                  type="button"
                  onClick={() => fileInput.current?.click()}
                  disabled={uploading}
                  style={{ alignSelf: "flex-start" }}
                >
                  {uploading
                    ? t("common.uploading")
                    : photoUrl
                      ? t("report.changePhoto")
                      : t("report.uploadPhoto")}
                </button>
              </span>
            </div>
            {error && <p className="error">{error}</p>}
            <div className="modal-actions">
              <button className="btn outline" type="button" onClick={onClose}>
                {t("common.cancel")}
              </button>
              <button className="btn" type="submit" disabled={uploading || saving}>
                {saving ? t("common.saving") : t("common.save")}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
