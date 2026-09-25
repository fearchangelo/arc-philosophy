import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api, uploadPhoto } from "../lib/api";
import { ConfirmDialog } from "./ConfirmDialog";
import { formatTime12h } from "../lib/formatMeeting";
import { useFeatureFlags } from "../lib/useFeatureFlags";
import { GoogleMapsLink } from "./GoogleMapsLink";
import type { Meeting } from "../lib/types";

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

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

export function MeetingsPanel({
  chapterId,
  canModerate,
  defaultAddress,
  instructions,
}: {
  chapterId: string;
  canModerate: boolean;
  /** Chapter.defaultMeetingAddress/meetingInstructions - passed down once
   *  ChapterChat.tsx's own chapter fetch resolves, which is usually after
   *  this component has already mounted (see the effect below). */
  defaultAddress?: string | null;
  instructions?: string | null;
}) {
  const flags = useFeatureFlags();
  const [meetings, setMeetings] = useState<Meeting[] | null>(null);
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [recurrenceForm, setRecurrenceForm] = useState({
    dayOfWeek: "4",
    time: "19:00",
    address: "",
    intervalWeeks: "1",
    startDate: new Date().toISOString().slice(0, 10),
    alternates: false,
    alternateDayOfWeek: "3",
    instructions: "",
  });
  const [manualForm, setManualForm] = useState({
    date: "",
    time: "19:00",
    address: "",
    topic: "",
    instructions: "",
  });
  // Collapsed by default - these two forms used to sit permanently open
  // under the upcoming-meetings list, which most visits to this panel
  // never touch (they're just checking what's scheduled).
  const [schedulingOpen, setSchedulingOpen] = useState(false);

  // Pre-fills the address once the chapter's default is known, but only
  // while the field is still untouched - defaultAddress usually arrives a
  // beat after mount (see the prop comment above), and this must never
  // clobber something a Leader already started typing.
  useEffect(() => {
    if (!defaultAddress) return;
    setRecurrenceForm((f) => (f.address ? f : { ...f, address: defaultAddress }));
    setManualForm((f) => (f.address ? f : { ...f, address: defaultAddress }));
  }, [defaultAddress]);

  // Loads the chapter's current recurrence rule (if any) into the form the
  // first time a Leader/Admin opens the scheduling panel, so editing an
  // existing series starts from what's actually saved instead of blank
  // defaults.
  useEffect(() => {
    if (!schedulingOpen) return;
    api
      .getRecurrence(chapterId)
      .then((rule) => {
        if (!rule) return;
        setRecurrenceForm({
          dayOfWeek: String(rule.dayOfWeek),
          time: rule.time,
          address: rule.address,
          intervalWeeks: String(rule.intervalWeeks ?? 1),
          startDate: rule.startDate ?? new Date().toISOString().slice(0, 10),
          alternates: rule.alternateDayOfWeek != null,
          alternateDayOfWeek: String(rule.alternateDayOfWeek ?? 3),
          instructions: rule.instructions ?? "",
        });
      })
      .catch(() => {});
  }, [schedulingOpen, chapterId]);

  async function refresh() {
    try {
      setMeetings(await api.listMeetings(chapterId));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load meetings");
    }
  }

  useEffect(() => {
    refresh();
  }, [chapterId]);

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

  async function handleRsvp(meeting: Meeting) {
    try {
      if (meeting.rsvped) await api.cancelRsvp(chapterId, meeting.date);
      else await api.rsvp(chapterId, meeting.date);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update RSVP");
    }
  }

  async function handleSetRecurrence(e: React.FormEvent) {
    e.preventDefault();
    try {
      await api.setRecurrence(chapterId, {
        dayOfWeek: Number(recurrenceForm.dayOfWeek),
        time: recurrenceForm.time,
        address: recurrenceForm.address,
        intervalWeeks: Number(recurrenceForm.intervalWeeks),
        startDate: recurrenceForm.startDate,
        alternateDayOfWeek: recurrenceForm.alternates
          ? Number(recurrenceForm.alternateDayOfWeek)
          : null,
        instructions: recurrenceForm.instructions || null,
      });
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not set recurring meeting");
    }
  }

  async function handleCreateManual(e: React.FormEvent) {
    e.preventDefault();
    try {
      await api.createMeeting(
        chapterId,
        manualForm.date,
        manualForm.time,
        manualForm.address,
        manualForm.topic || undefined,
        manualForm.instructions || null,
      );
      setManualForm({ date: "", time: "19:00", address: "", topic: "", instructions: "" });
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create meeting");
    }
  }

  const selectedMeeting = meetings?.find((m) => m.date === selectedDate) ?? null;

  return (
    <div className="admin-panel">
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
        <h3>Upcoming Meetings</h3>
        <Link to="/guide" className="mute-btn">
          New here? See the Meetup Guide
        </Link>
      </div>
      {error && <p className="error">{error}</p>}
      {!meetings && <p className="loading">Loading&hellip;</p>}
      {meetings && meetings.length === 0 && (
        <p className="muted">No upcoming meetings scheduled.</p>
      )}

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
          onRsvp={handleRsvp}
          onCancelled={refresh}
          instructions={instructions}
        />
      )}

      {canModerate && !schedulingOpen && (
        <button className="mute-btn" onClick={() => setSchedulingOpen(true)}>
          + Schedule a meeting
        </button>
      )}

      {canModerate && schedulingOpen && (
        <>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <h3>Recurring Meeting</h3>
            <button className="mute-btn" onClick={() => setSchedulingOpen(false)}>
              Hide
            </button>
          </div>
          <form className="inline-form" onSubmit={handleSetRecurrence}>
            <select
              value={recurrenceForm.dayOfWeek}
              onChange={(e) => setRecurrenceForm((f) => ({ ...f, dayOfWeek: e.target.value }))}
            >
              {WEEKDAYS.map((day, i) => (
                <option key={day} value={i}>
                  {day}
                </option>
              ))}
            </select>
            <input
              type="time"
              value={recurrenceForm.time}
              onChange={(e) => setRecurrenceForm((f) => ({ ...f, time: e.target.value }))}
            />
            <select
              value={recurrenceForm.intervalWeeks}
              onChange={(e) => setRecurrenceForm((f) => ({ ...f, intervalWeeks: e.target.value }))}
              disabled={recurrenceForm.alternates}
            >
              <option value="1">Every week</option>
              <option value="2">Every 2 weeks</option>
              <option value="4">Every month</option>
            </select>
            {(recurrenceForm.intervalWeeks !== "1" || recurrenceForm.alternates) && (
              <input
                type="date"
                title="Starting"
                value={recurrenceForm.startDate}
                onChange={(e) => setRecurrenceForm((f) => ({ ...f, startDate: e.target.value }))}
                required
              />
            )}
            <input
              placeholder="Address"
              value={recurrenceForm.address}
              onChange={(e) => setRecurrenceForm((f) => ({ ...f, address: e.target.value }))}
              required
            />
            {flags.meetingInstructions && (
              <input
                placeholder="Meeting instructions (optional)"
                value={recurrenceForm.instructions}
                onChange={(e) => setRecurrenceForm((f) => ({ ...f, instructions: e.target.value }))}
              />
            )}
            <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13 }}>
              <input
                type="checkbox"
                checked={recurrenceForm.alternates}
                onChange={(e) =>
                  setRecurrenceForm((f) => ({
                    ...f,
                    alternates: e.target.checked,
                    intervalWeeks: e.target.checked ? "1" : f.intervalWeeks,
                  }))
                }
              />
              Alternates with another weekday
            </label>
            {recurrenceForm.alternates && (
              <select
                value={recurrenceForm.alternateDayOfWeek}
                onChange={(e) =>
                  setRecurrenceForm((f) => ({ ...f, alternateDayOfWeek: e.target.value }))
                }
              >
                {WEEKDAYS.map((day, i) => (
                  <option key={day} value={i}>
                    {day}
                  </option>
                ))}
              </select>
            )}
            <button className="btn" type="submit">
              Save
            </button>
          </form>

          <h3>One-off Meeting</h3>
          <form className="inline-form" onSubmit={handleCreateManual}>
            <input
              type="date"
              value={manualForm.date}
              onChange={(e) => setManualForm((f) => ({ ...f, date: e.target.value }))}
              required
            />
            <input
              type="time"
              value={manualForm.time}
              onChange={(e) => setManualForm((f) => ({ ...f, time: e.target.value }))}
            />
            <input
              placeholder="Address"
              value={manualForm.address}
              onChange={(e) => setManualForm((f) => ({ ...f, address: e.target.value }))}
              required
            />
            <input
              placeholder="Topic (optional)"
              value={manualForm.topic}
              onChange={(e) => setManualForm((f) => ({ ...f, topic: e.target.value }))}
            />
            {flags.meetingInstructions && (
              <input
                placeholder="Meeting instructions (optional)"
                value={manualForm.instructions}
                onChange={(e) => setManualForm((f) => ({ ...f, instructions: e.target.value }))}
              />
            )}
            <button className="btn" type="submit">
              Add
            </button>
          </form>
        </>
      )}
    </div>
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
  onRsvp: (meeting: Meeting) => void;
  onCancelled: () => void;
  instructions?: string | null;
}) {
  const [confirmingCancel, setConfirmingCancel] = useState(false);
  const [canceling, setCanceling] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);

  async function handleCancel() {
    setCanceling(true);
    setCancelError(null);
    try {
      await api.cancelMeeting(chapterId, meeting.date);
      setConfirmingCancel(false);
      onCancelled();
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
        <button className={meeting.rsvped ? "btn outline" : "btn"} onClick={() => onRsvp(meeting)}>
          {meeting.rsvped ? "Withdraw from Meeting" : "Attend"}
        </button>
      </div>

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
