import { useEffect, useState } from "react";
import { api, uploadPhoto } from "../lib/api";
import { ConfirmDialog } from "./ConfirmDialog";
import { formatTime12h } from "../lib/formatMeeting";
import { GoogleMapsLink } from "./GoogleMapsLink";
import type { Meeting, RsvpEntry } from "../lib/types";

function formatPillDate(date: string): string {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

function formatFullDate(date: string): string {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString(undefined, {
    weekday: "long",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

// The pill-date-selector + single expanded detail card, shared by every
// place that shows a group's upcoming meetings: the full group page
// (MeetingsPanel.tsx, which adds Leader/Admin scheduling on top),
// OnboardingWelcome.tsx's "join a meeting" step, and the signed-out/
// non-member preview gate (ChapterChat.tsx) - previously each of these
// had its own, visually different meeting list. onRsvp is omitted
// entirely for the non-member gate (no membership, nothing to RSVP to
// yet) - the detail card just hides the Attend/Withdraw button rather
// than rendering one that can't work.
export function UpcomingMeetingsList({
  meetings,
  chapterId,
  canModerate,
  onRsvp,
  onCancelled,
  instructions,
  emptyMessage = "No upcoming meetings scheduled.",
}: {
  meetings: Meeting[] | null;
  chapterId: string;
  canModerate: boolean;
  onRsvp?: (meeting: Meeting) => void;
  onCancelled?: () => void;
  instructions?: string | null;
  emptyMessage?: string;
}) {
  const [selectedDate, setSelectedDate] = useState<string | null>(null);

  // Keeps a valid selection as meetings load/refresh - defaults to the
  // soonest upcoming one, and falls back to it again if the previously
  // selected date drops off the list (e.g. it just passed, or a moderator
  // deleted it).
  useEffect(() => {
    if (!meetings) return;
    setSelectedDate((prev) =>
      prev && meetings.some((m) => m.date === prev) ? prev : (meetings[0]?.date ?? null),
    );
  }, [meetings]);

  const selectedMeeting = meetings?.find((m) => m.date === selectedDate) ?? null;

  return (
    <>
      {!meetings && <p className="loading">Loading&hellip;</p>}
      {meetings && meetings.length === 0 && <p className="muted">{emptyMessage}</p>}

      {meetings && meetings.length > 0 && (
        <div className="meeting-pills">
          {meetings.map((m) => (
            <button
              key={m.date}
              type="button"
              data-date={m.date}
              className={`meeting-pill${m.date === selectedDate ? " selected" : ""}`}
              onClick={() => setSelectedDate(m.date)}
            >
              {formatPillDate(m.date)} @ {formatTime12h(m.time)}
            </button>
          ))}
        </div>
      )}

      {selectedMeeting && (
        <MeetingDetailCard
          chapterId={chapterId}
          meeting={selectedMeeting}
          canModerate={canModerate}
          onRsvp={onRsvp}
          onCancelled={onCancelled}
          instructions={instructions}
        />
      )}
    </>
  );
}

function MeetingDetailCard({
  chapterId,
  meeting,
  canModerate,
  onRsvp,
  onCancelled,
  instructions,
}: {
  chapterId: string;
  meeting: Meeting;
  canModerate: boolean;
  onRsvp?: (meeting: Meeting) => void;
  onCancelled?: () => void;
  instructions?: string | null;
}) {
  const [confirmingCancel, setConfirmingCancel] = useState(false);
  const [canceling, setCanceling] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);

  // A Leader's manual override for this specific meeting, if set, else
  // whatever topic is live for this meeting's own week (see
  // handler.ts's GET .../meetings) - "TBD" only once both are absent.
  const topicName = (meeting.materialized ? meeting.topic : null) ?? meeting.effectiveTopic?.text ?? null;

  async function handleCancel() {
    setCanceling(true);
    setCancelError(null);
    try {
      await api.cancelMeeting(chapterId, meeting.date);
      setConfirmingCancel(false);
      onCancelled?.();
    } catch (err) {
      setCancelError(err instanceof Error ? err.message : "Could not cancel this meeting");
    } finally {
      setCanceling(false);
    }
  }

  return (
    <div className="meeting-detail-card">
      <div className="meeting-detail-header">
        <div>
          <strong>{formatFullDate(meeting.date)}</strong>
          <span className="distance"> &middot; {formatTime12h(meeting.time)}</span>
          <span className="distance">
            {" "}
            &middot; {meeting.rsvpCount} RSVP{meeting.rsvpCount === 1 ? "" : "s"}
          </span>
        </div>
        {onRsvp && (
          <button className={meeting.rsvped ? "btn outline" : "btn"} onClick={() => onRsvp(meeting)}>
            {meeting.rsvped ? "Withdraw from Meeting" : "Attend"}
          </button>
        )}
      </div>

      <p className="hint" style={{ margin: "4px 0 0" }}>
        Topic: {topicName ?? "TBD"}
      </p>

      {canModerate && (
        <RsvpListDisclosure key={meeting.date} chapterId={chapterId} meeting={meeting} />
      )}

      <div className="location-card">
        <div className="location-map">
          <iframe
            title={`Map for ${meeting.address}`}
            src={`https://www.google.com/maps?q=${encodeURIComponent(meeting.address)}&output=embed`}
            loading="lazy"
            referrerPolicy="no-referrer-when-downgrade"
          />
        </div>
        <div className="location-info">
          <strong>{meeting.address}</strong>
          <GoogleMapsLink address={meeting.address} />
          {instructions && (
            <p className="hint" style={{ whiteSpace: "pre-line", margin: "4px 0 0" }}>
              {instructions}
            </p>
          )}
          {meeting.instructions && (
            <p className="hint" style={{ whiteSpace: "pre-line", margin: "4px 0 0" }}>
              {meeting.instructions}
            </p>
          )}
        </div>
      </div>

      {canModerate && <MeetingModerationDetail meeting={meeting} />}

      {canModerate && meeting.materialized && (
        <button
          className="mute-btn"
          style={{ color: "var(--danger)", marginTop: 10 }}
          onClick={() => setConfirmingCancel(true)}
        >
          Cancel this meeting
        </button>
      )}
      {cancelError && <p className="error">{cancelError}</p>}

      <ConfirmDialog
        open={confirmingCancel}
        message="Cancel this meeting? Everyone who RSVP'd will be notified."
        confirmLabel={canceling ? "Canceling…" : "Cancel Meeting"}
        danger
        busy={canceling}
        onConfirm={handleCancel}
        onCancel={() => setConfirmingCancel(false)}
      />
    </div>
  );
}

// Leader/Admin-only (api/src/http/handler.ts's requireLeaderOrAdmin) - the
// RSVP count above is visible to everyone, but who actually RSVP'd is
// oversight information, same tier as the member roster (SPEC.md's
// Meetings section). Fetched lazily on first expand, not alongside the
// meeting itself, since most visits to this card never open it.
function RsvpListDisclosure({ chapterId, meeting }: { chapterId: string; meeting: Meeting }) {
  const [open, setOpen] = useState(false);
  const [rsvps, setRsvps] = useState<RsvpEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  function toggle() {
    const next = !open;
    setOpen(next);
    if (next && rsvps === null) {
      api
        .listRsvps(chapterId, meeting.date)
        .then(setRsvps)
        .catch((err: unknown) => setError(err instanceof Error ? err.message : "Could not load RSVPs"));
    }
  }

  return (
    <div style={{ marginTop: 10 }}>
      <button className="mute-btn" onClick={toggle}>
        {open ? "Hide RSVPs" : "View RSVPs"}
      </button>
      {open && (
        <div
          style={{
            fontSize: 13,
            background: "var(--surface)",
            border: "1px solid var(--line)",
            borderRadius: "var(--radius-sm)",
            padding: 14,
            marginTop: 6,
          }}
        >
          {error && <p className="error">{error}</p>}
          {!error && !rsvps && <p className="loading">Loading&hellip;</p>}
          {!error && rsvps && rsvps.length === 0 && <p className="muted">No RSVPs yet.</p>}
          {!error && rsvps && rsvps.length > 0 && (
            <ul style={{ margin: 0, paddingLeft: 18 }}>
              {rsvps.map((r) => (
                <li key={r.userId}>{r.userName}</li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

function MeetingModerationDetail({ meeting }: { meeting: Meeting }) {
  const [attendanceCount, setAttendanceCount] = useState(
    meeting.materialized && meeting.attendanceCount !== null ? String(meeting.attendanceCount) : "",
  );
  const [photoUrl, setPhotoUrl] = useState(
    meeting.materialized ? (meeting.photoUrl ?? undefined) : undefined,
  );
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handlePhotoChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setError(null);
    try {
      const { uploadUrl, photoUrl: newUrl } = await api.getPhotoUploadUrl(
        meeting.chapterId,
        meeting.date,
        file.type,
      );
      await uploadPhoto(uploadUrl, file);
      setPhotoUrl(newUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not upload photo");
    } finally {
      setUploading(false);
    }
  }

  async function handleSaveAttendance() {
    try {
      await api.reportAttendance(
        meeting.chapterId,
        meeting.date,
        Number(attendanceCount),
        photoUrl,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save attendance");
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
        Facilitator only: Report actual attendance and upload the group picture below.
      </p>
      <div className="inline-form">
        <input
          type="number"
          min={0}
          placeholder="Attendance count"
          value={attendanceCount}
          onChange={(e) => setAttendanceCount(e.target.value)}
        />
        <input
          type="file"
          accept="image/jpeg,image/png"
          onChange={handlePhotoChange}
          disabled={uploading}
        />
        <button className="btn outline" onClick={handleSaveAttendance} disabled={uploading}>
          Save
        </button>
      </div>
      {photoUrl && (
        <img
          src={photoUrl}
          alt="Meeting group photo"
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
