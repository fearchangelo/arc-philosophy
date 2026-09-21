import { useEffect, useState } from "react";
import { api, uploadPhoto } from "../lib/api";
import type { Meeting, Rsvp, TopicCatalogEntry } from "../lib/types";

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

function formatDate(date: string): string {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString(undefined, {
    weekday: "short",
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
  const [meetings, setMeetings] = useState<Meeting[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [topicsByName, setTopicsByName] = useState<Map<string, TopicCatalogEntry>>(new Map());
  const [recurrenceForm, setRecurrenceForm] = useState({ dayOfWeek: "4", time: "19:00", address: "" });
  const [manualForm, setManualForm] = useState({ date: "", time: "19:00", address: "", topic: "" });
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

  // Looked up by name (meetings only store the topic's plain text name, not
  // a slug/id reference) to enrich the expanded row with the catalog's
  // description/jump-off questions/image - best-effort, so a topic that
  // isn't in the catalog (or was renamed since) just shows its name.
  useEffect(() => {
    api
      .listTopicCatalog()
      .then((catalog) => setTopicsByName(new Map(catalog.map((t) => [t.name.trim().toLowerCase(), t]))))
      .catch(() => {});
  }, []);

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
      );
      setManualForm({ date: "", time: "19:00", address: "", topic: "" });
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create meeting");
    }
  }

  return (
    <div className="admin-panel">
      <h3>Meetings</h3>
      {error && <p className="error">{error}</p>}
      {!meetings && <p className="loading">Loading&hellip;</p>}
      {meetings && (
        <ul className="chapter-list">
          {meetings.map((m) => (
            <MeetingRow
              key={m.date}
              meeting={m}
              canModerate={canModerate}
              onRsvp={handleRsvp}
              topic={
                m.materialized && m.topic ? topicsByName.get(m.topic.trim().toLowerCase()) : undefined
              }
            />
          ))}
          {meetings.length === 0 && <li>No upcoming meetings scheduled.</li>}
        </ul>
      )}

      {instructions && (
        <p className="hint" style={{ whiteSpace: "pre-line" }}>
          <strong>Getting there:</strong> {instructions}
        </p>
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
            <input
              placeholder="Address"
              value={recurrenceForm.address}
              onChange={(e) => setRecurrenceForm((f) => ({ ...f, address: e.target.value }))}
              required
            />
            <button className="btn outline" type="submit">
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
            <button className="btn outline" type="submit">
              Add
            </button>
          </form>
        </>
      )}
    </div>
  );
}

function MeetingRow({
  meeting,
  canModerate,
  onRsvp,
  topic,
}: {
  meeting: Meeting;
  canModerate: boolean;
  onRsvp: (meeting: Meeting) => void;
  /** The catalog entry behind meeting.topic's plain-text name, if any. */
  topic?: TopicCatalogEntry;
}) {
  const [expanded, setExpanded] = useState(false);
  const topicName = meeting.materialized ? meeting.topic : null;

  return (
    <li className="stack-row">
      {/* A div, not a button - it wraps the RSVP/Manage buttons below, and
          buttons can't nest. Their own onClick calls stopPropagation so
          clicking them doesn't also toggle this row. */}
      <div
        onClick={() => setExpanded((v) => !v)}
        style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 8, cursor: "pointer" }}
      >
        <span style={{ minWidth: 0, flex: "1 1 200px", overflowWrap: "break-word" }}>
          {formatDate(meeting.date)} at {meeting.time} &mdash; {meeting.address}
          <span className="distance"> ({meeting.source})</span>
          {topicName && <span className="distance"> &mdash; topic: {topicName}</span>}
        </span>
        <span style={{ display: "flex", gap: 12, flexShrink: 0 }}>
          <button
            className="mute-btn"
            onClick={(e) => {
              e.stopPropagation();
              onRsvp(meeting);
            }}
          >
            {meeting.rsvped ? "Cancel RSVP" : "RSVP"}
          </button>
          <span className="distance" aria-hidden="true">
            {expanded ? "▾ Hide" : "▸ Details"}
          </span>
        </span>
      </div>
      {expanded && (
        <div
          style={{
            fontSize: 13,
            background: "var(--paper)",
            border: "1px solid var(--line)",
            borderRadius: "var(--radius-sm)",
            padding: 14,
            display: "flex",
            flexDirection: "column",
            gap: 8,
          }}
        >
          <div>
            <strong>Topic:</strong> {topicName ?? "TBD"}
          </div>
          {topic?.imageUrl && (
            <img
              src={topic.imageUrl}
              alt=""
              style={{ maxWidth: 200, borderRadius: "var(--radius-sm)", display: "block" }}
            />
          )}
          {topic?.description && (
            <div>
              <strong>Description:</strong> {topic.description}
            </div>
          )}
          {topic?.jumpOffQuestions && (
            <div>
              <strong>Jump-Off Questions:</strong>
              <p style={{ whiteSpace: "pre-line", margin: "4px 0 0" }}>{topic.jumpOffQuestions}</p>
            </div>
          )}
          {canModerate && <MeetingModerationDetail meeting={meeting} />}
        </div>
      )}
    </li>
  );
}

function MeetingModerationDetail({ meeting }: { meeting: Meeting }) {
  const [rsvps, setRsvps] = useState<Rsvp[] | null>(null);
  const [attendanceCount, setAttendanceCount] = useState(
    meeting.materialized && meeting.attendanceCount !== null ? String(meeting.attendanceCount) : "",
  );
  const [photoUrl, setPhotoUrl] = useState(
    meeting.materialized ? (meeting.photoUrl ?? undefined) : undefined,
  );
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .listRsvps(meeting.chapterId, meeting.date)
      .then(setRsvps)
      .catch((err: unknown) => setError(String(err)));
  }, [meeting.chapterId, meeting.date]);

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
      await api.reportAttendance(meeting.chapterId, meeting.date, Number(attendanceCount), photoUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save attendance");
    }
  }

  return (
    <div
      style={{
        fontSize: 13,
        background: "var(--paper)",
        border: "1px solid var(--line)",
        borderRadius: "var(--radius-sm)",
        padding: 14,
      }}
    >
      <p>RSVPs: {rsvps ? rsvps.length : "…"} (attendance below is the reliable count)</p>
      <div className="inline-form">
        <input
          type="number"
          min={0}
          placeholder="Attendance count"
          value={attendanceCount}
          onChange={(e) => setAttendanceCount(e.target.value)}
        />
        <input type="file" accept="image/jpeg,image/png" onChange={handlePhotoChange} disabled={uploading} />
        <button className="btn outline" onClick={handleSaveAttendance} disabled={uploading}>
          Save
        </button>
      </div>
      {photoUrl && (
        <img
          src={photoUrl}
          alt="Meeting group photo"
          style={{ maxWidth: 200, marginTop: 10, borderRadius: "var(--radius-sm)", display: "block" }}
        />
      )}
      {error && <p className="error">{error}</p>}
    </div>
  );
}
