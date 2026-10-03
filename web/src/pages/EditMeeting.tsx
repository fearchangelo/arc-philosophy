import { useEffect, useState } from "react";
import { Link, Navigate, useNavigate, useParams } from "react-router-dom";
import { api } from "../lib/api";
import { decodeClaims, getIdToken, isAdmin as isAdminClaim } from "../lib/auth";
import { useFeatureFlags } from "../lib/useFeatureFlags";
import { useTopicCatalog } from "../lib/useTopicCatalog";
import type { Chapter, MeetingWithReviews } from "../lib/types";

function formatFullDate(date: string): string {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString(undefined, {
    weekday: "long",
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

// A Facilitator/Admin's edit of one upcoming meeting - its own screen
// (MeetingDetail.tsx's "Edit meeting" leads here) rather than an inline row
// of inputs. Changing the date moves the meeting (api/src/meetings/repo.ts's
// moveMeeting): RSVPs come along and the old date's link points on. Save
// returns to the meeting (at its new date if moved); Discard returns
// without saving. Instructions follow the meetingInstructions flag, same
// as everywhere else they're edited.
export function EditMeeting() {
  const { chapterId, date } = useParams<{ chapterId: string; date: string }>();
  const navigate = useNavigate();
  const flags = useFeatureFlags();
  const token = getIdToken();
  const admin = token ? isAdminClaim(decodeClaims(token)) : false;

  const [chapter, setChapter] = useState<Chapter | null>(null);
  const [meeting, setMeeting] = useState<MeetingWithReviews | null>(null);
  // null while checking - the API enforces this too (requireLeaderOrAdmin).
  const [allowed, setAllowed] = useState<boolean | null>(admin ? true : null);
  const catalog = useTopicCatalog(allowed === true);
  const [form, setForm] = useState({
    date: "",
    time: "",
    address: "",
    topic: "",
    instructions: "",
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!chapterId || !date) return;
    api
      .getChapter(chapterId)
      .then(setChapter)
      .catch(() => {});
    api
      .getMeeting(chapterId, date)
      .then((m) => {
        setMeeting(m);
        setForm({
          date: m.date,
          time: m.time,
          address: m.address,
          topic: (m.materialized ? m.topic : null) ?? "",
          instructions: m.instructions ?? "",
        });
      })
      .catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)));
    if (!admin) {
      api
        .getMyMembership(chapterId)
        .then((m) => setAllowed(m.role === "leader"))
        .catch(() => setAllowed(false));
    }
  }, [chapterId, date, admin]);

  const meetingPath = `/chapters/${chapterId}/meetings/${date}`;

  if (allowed === false) return <Navigate to={meetingPath} replace />;

  if (!meeting || allowed === null) {
    return (
      <div className="page">
        {error ? <p className="error">{error}</p> : <p className="loading">Loading&hellip;</p>}
      </div>
    );
  }

  const today = new Date().toISOString().slice(0, 10);
  if (meeting.status === "canceled" || meeting.date < today) {
    return (
      <div className="page">
        <p className="muted">
          {meeting.status === "canceled"
            ? "This meeting has been canceled, so it can't be edited."
            : "This meeting has already happened, so it can't be edited."}
        </p>
        <Link className="btn outline" to={meetingPath}>
          Back to the meeting
        </Link>
      </div>
    );
  }

  function set<K extends keyof typeof form>(key: K, value: (typeof form)[K]) {
    setForm((f) => ({ ...f, [key]: value }));
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!chapterId || !date) return;
    setSaving(true);
    setError(null);
    try {
      const saved = await api.updateMeeting(chapterId, date, {
        date: form.date,
        time: form.time,
        address: form.address,
        topic: form.topic.trim() || null,
        instructions: flags.meetingInstructions ? form.instructions || null : undefined,
      });
      navigate(`/chapters/${chapterId}/meetings/${saved.date}`, { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save this meeting");
      setSaving(false);
    }
  }

  return (
    <div className="page">
      {chapter && (
        <Link className="meeting-group-link" to={`/chapters/${chapterId}`}>
          {chapter.name}
        </Link>
      )}
      <h2 className="meeting-date">Edit meeting</h2>
      <p className="hint" style={{ textAlign: "center", marginTop: -4 }}>
        {formatFullDate(meeting.date)}
      </p>

      <form className="form-grid edit-meeting-form" onSubmit={handleSave}>
        <div className="form-pair">
          <label>
            Date
            <input
              type="date"
              min={today}
              value={form.date}
              onChange={(e) => set("date", e.target.value)}
              required
            />
          </label>
          <label>
            Time
            <input
              type="time"
              value={form.time}
              onChange={(e) => set("time", e.target.value)}
              required
            />
          </label>
        </div>
        {form.date !== meeting.date && (
          <p className="hint" style={{ margin: "-8px 0 0" }}>
            Saving moves this meeting to the new date. Everyone who RSVP&rsquo;d comes along and
            gets a notification.
          </p>
        )}

        <label>
          Location
          <input
            placeholder="123 Main St, Springfield"
            value={form.address}
            onChange={(e) => set("address", e.target.value)}
            required
          />
        </label>

        <label>
          Topic (optional)
          <input
            placeholder="Leave empty to use this week's topic"
            list="edit-meeting-topic-catalog"
            value={form.topic}
            onChange={(e) => set("topic", e.target.value)}
          />
        </label>
        <datalist id="edit-meeting-topic-catalog">
          {catalog.map((t) => (
            <option key={t.slug} value={t.name} />
          ))}
        </datalist>

        {flags.meetingInstructions && (
          <label>
            Special instructions (optional)
            <textarea
              rows={3}
              placeholder="e.g. We're in the back room this week"
              value={form.instructions}
              onChange={(e) => set("instructions", e.target.value)}
            />
          </label>
        )}

        {error && <p className="error">{error}</p>}

        <div className="form-actions">
          <button className="btn" type="submit" disabled={saving}>
            {saving ? "Saving…" : "Save Changes"}
          </button>
          <Link className="btn outline" to={meetingPath}>
            Discard Changes
          </Link>
        </div>
      </form>
    </div>
  );
}
