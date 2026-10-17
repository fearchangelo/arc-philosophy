import { useState } from "react";
import { api, uploadPhoto } from "../lib/api";
import type { Meeting } from "../lib/types";
import { t } from "../i18n";

// Leader/Admin "report actual attendance + upload the group photo" form -
// shared by UpcomingMeetingsList.tsx's detail card and MeetingDetail.tsx
// (a past meeting's own page, which is where Home.tsx's "Pending meeting
// reports" rows lead). The photo upload only stages the file in S3; the
// count and photo URL are saved together by Save (PUT .../attendance),
// which also materializes a still-virtual recurring occurrence.
export function MeetingReportForm({
  meeting,
  onSaved,
}: {
  meeting: Meeting;
  onSaved?: () => void;
}) {
  const [attendanceCount, setAttendanceCount] = useState(
    // Starts at the RSVP count - usually close, and quicker to adjust.
    String(
      meeting.materialized && meeting.attendanceCount !== null
        ? meeting.attendanceCount
        : meeting.rsvpCount,
    ),
  );
  const [photoUrl, setPhotoUrl] = useState(
    meeting.materialized ? (meeting.photoUrl ?? undefined) : undefined,
  );
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handlePhotoChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setError(null);
    setSaved(false);
    try {
      const { uploadUrl, photoUrl: newUrl } = await api.getPhotoUploadUrl(
        meeting.chapterId,
        meeting.date,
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
      await api.reportAttendance(
        meeting.chapterId,
        meeting.date,
        Number(attendanceCount),
        photoUrl,
      );
      setSaved(true);
      onSaved?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("report.couldNotSave"));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      style={{
        fontSize: 13,
        background: "var(--surface)",
        border: "1px solid var(--line)",
        borderRadius: "var(--radius-sm)",
        padding: 14,
        marginTop: 10,
      }}
    >
      <p className="hint" style={{ margin: "0 0 8px" }}>
        {t("report.intro")}
      </p>
      <form className="inline-form" onSubmit={handleSave}>
        <input
          type="number"
          min={0}
          required
          placeholder={t("report.attendanceCount")}
          value={attendanceCount}
          onChange={(e) => {
            setAttendanceCount(e.target.value);
            setSaved(false);
          }}
        />
        <input
          type="file"
          accept="image/jpeg,image/png"
          onChange={handlePhotoChange}
          disabled={uploading}
        />
        <button className="btn" type="submit" disabled={uploading || saving}>
          {saving ? t("common.saving") : t("common.save")}
        </button>
      </form>
      {saved && <p className="hint">{t("common.saved")}</p>}
      {photoUrl && (
        <img
          src={photoUrl}
          alt={t("meeting.groupPhotoAlt")}
          style={{
            maxWidth: 200,
            marginTop: 10,
            borderRadius: "var(--radius-sm)",
            display: "block",
          }}
        />
      )}
      {error && <p className="error">{error}</p>}
    </div>
  );
}
