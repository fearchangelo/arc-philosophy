import { useEffect, useState } from "react";
import { Link, Navigate, useNavigate, useParams } from "react-router-dom";
import { api } from "../lib/api";
import { decodeClaims, getIdToken, isAdmin as isAdminClaim } from "../lib/auth";
import { useTopicCatalog } from "../lib/useTopicCatalog";
import { TopicCombobox } from "../components/TopicCombobox";
import type { Chapter, MeetingWithReviews } from "../lib/types";
import { locale, t } from "../i18n";

function formatFullDate(date: string): string {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString(locale(), {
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
// without saving. Special instructions are always editable here (unlike
// the schedule forms, where they follow the meetingInstructions flag).
export function EditMeeting() {
  const { chapterId, date } = useParams<{ chapterId: string; date: string }>();
  const navigate = useNavigate();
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
        {error ? (
          <p className="error">{error}</p>
        ) : (
          <p className="loading">{t("common.loading")}</p>
        )}
      </div>
    );
  }

  const today = new Date().toISOString().slice(0, 10);
  if (meeting.status === "canceled" || meeting.date < today) {
    return (
      <div className="page">
        <p className="muted">
          {meeting.status === "canceled"
            ? t("editMeeting.canceledCantEdit")
            : t("editMeeting.pastCantEdit")}
        </p>
        <Link className="btn outline" to={meetingPath}>
          {t("editMeeting.back")}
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
        instructions: form.instructions || null,
      });
      navigate(`/chapters/${chapterId}/meetings/${saved.date}`, { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : t("editMeeting.couldNotSave"));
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
      <h2 className="meeting-date">{t("meeting.edit")}</h2>
      <p className="hint" style={{ textAlign: "center", marginTop: -4 }}>
        {formatFullDate(meeting.date)}
      </p>

      <form className="form-grid edit-meeting-form" onSubmit={handleSave}>
        <div className="form-pair">
          <label>
            {t("form.date")}
            <input
              type="date"
              min={today}
              value={form.date}
              onChange={(e) => set("date", e.target.value)}
              required
            />
          </label>
          <label>
            {t("form.time")}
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
            {t("editMeeting.moveNotice")}
          </p>
        )}

        <label>
          {t("editMeeting.location")}
          <input
            placeholder={t("form.addressPlaceholder")}
            value={form.address}
            onChange={(e) => set("address", e.target.value)}
            required
          />
        </label>

        <label>
          {t("editMeeting.specialInstructions")}
          <textarea
            rows={3}
            placeholder={t("editMeeting.instructionsPlaceholder")}
            value={form.instructions}
            onChange={(e) => set("instructions", e.target.value)}
          />
        </label>

        <label>
          {t("form.topicOptional")}
          <TopicCombobox
            value={form.topic}
            onChange={(v) => set("topic", v)}
            topics={catalog}
            placeholder={t("editMeeting.topicPlaceholder")}
          />
        </label>

        {error && <p className="error">{error}</p>}

        <div className="form-actions">
          <button className="btn" type="submit" disabled={saving}>
            {saving ? t("common.saving") : t("common.saveChanges")}
          </button>
          <Link className="btn outline" to={meetingPath}>
            {t("editMeeting.discard")}
          </Link>
        </div>
      </form>
    </div>
  );
}
