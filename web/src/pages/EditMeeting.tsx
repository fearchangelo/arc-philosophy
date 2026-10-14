import { useEffect, useState } from "react";
import { Link, Navigate, useNavigate, useParams } from "react-router-dom";
import { api, uploadImage } from "../lib/api";
import { decodeClaims, getIdToken, isAdmin as isAdminClaim } from "../lib/auth";
import { useTopicCatalog } from "../lib/useTopicCatalog";
import { TopicCombobox } from "../components/TopicCombobox";
import { LocationPicker } from "../components/LocationPicker";
import { RsvpSettingsFields } from "../components/RsvpSettingsFields";
import { DEFAULT_RSVP_SETTINGS, type Chapter, type MeetingWithReviews } from "../lib/types";
import { hasMeetingStarted } from "../lib/timezone";
import { locale, t } from "../i18n";
import { usePageLoading } from "../lib/pageReady";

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
  const emptyForm = {
    date: "",
    time: "",
    address: "",
    topic: "",
    instructions: "",
    imageUrl: null as string | null,
    rsvpSettings: DEFAULT_RSVP_SETTINGS,
  };
  const [form, setForm] = useState(emptyForm);
  // What was loaded - Save sends only what changed, so e.g. a new picture
  // alone doesn't notify everyone who RSVP'd that the meeting changed.
  const [initial, setInitial] = useState(emptyForm);
  const [uploading, setUploading] = useState(false);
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
        const loaded = {
          date: m.date,
          time: m.time,
          address: m.address,
          topic: (m.materialized ? m.topic : null) ?? "",
          instructions: m.instructions ?? "",
          imageUrl: m.imageUrl ?? null,
          rsvpSettings: m.rsvpSettings ?? DEFAULT_RSVP_SETTINGS,
        };
        setForm(loaded);
        setInitial(loaded);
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

  usePageLoading((!meeting || allowed === null) && !error);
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
  // "Past" means this meeting's actual start (date+time, in the group's
  // own timezone) has passed - see MeetingDetail.tsx's isPast for the
  // same reasoning and the UTC fallback.
  const isPast = hasMeetingStarted(meeting.date, meeting.time, chapter?.timezone ?? "UTC");
  if (meeting.status === "canceled" || isPast) {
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

  async function handleImageChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file || !chapterId || !date) return;
    setUploading(true);
    setError(null);
    try {
      set(
        "imageUrl",
        await uploadImage(file, (contentType) =>
          api.getPhotoUploadUrl(chapterId, date, contentType),
        ),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : t("common.couldNotUploadPhoto"));
    } finally {
      setUploading(false);
    }
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!chapterId || !date) return;
    setSaving(true);
    setError(null);
    try {
      const edits: Parameters<typeof api.updateMeeting>[2] = {};
      if (form.date !== initial.date) edits.date = form.date;
      if (form.time !== initial.time) edits.time = form.time;
      if (form.address !== initial.address) edits.address = form.address;
      if (form.topic.trim() !== initial.topic.trim()) edits.topic = form.topic.trim() || null;
      if (form.instructions !== initial.instructions) {
        edits.instructions = form.instructions || null;
      }
      if (form.imageUrl !== initial.imageUrl) edits.imageUrl = form.imageUrl;
      // Only when changed - an untouched recurring meeting keeps following
      // its series' settings instead of freezing a copy of them.
      if (JSON.stringify(form.rsvpSettings) !== JSON.stringify(initial.rsvpSettings)) {
        edits.rsvpSettings = form.rsvpSettings;
      }
      const saved = await api.updateMeeting(chapterId, date, edits);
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

        <div className="form-field">
          {t("editMeeting.location")}
          <LocationPicker
            chapterId={chapterId ?? ""}
            value={form.address}
            onChange={(address) => set("address", address)}
            required
          />
        </div>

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
          {t("editMeeting.image")}
          <input
            type="file"
            accept="image/jpeg,image/png"
            onChange={handleImageChange}
            disabled={uploading}
          />
        </label>
        <p className="hint" style={{ margin: "-8px 0 0" }}>
          {uploading ? t("common.uploading") : t("editMeeting.imageHint")}
        </p>
        {(form.imageUrl ?? chapter?.groupPhotoUrl) && (
          <div>
            <img
              src={form.imageUrl ?? chapter!.groupPhotoUrl!}
              alt=""
              style={{ maxWidth: 240, borderRadius: "var(--radius-sm)", display: "block" }}
            />
            {form.imageUrl && (
              <button type="button" className="text-btn" onClick={() => set("imageUrl", null)}>
                {t("editMeeting.removeImage")}
              </button>
            )}
          </div>
        )}

        <label>
          {t("form.topicOptional")}
          <TopicCombobox
            value={form.topic}
            onChange={(v) => set("topic", v)}
            topics={catalog}
            placeholder={t("editMeeting.topicPlaceholder")}
          />
        </label>

        <RsvpSettingsFields
          value={form.rsvpSettings}
          onChange={(rsvpSettings) => set("rsvpSettings", rsvpSettings)}
        />

        {error && <p className="error">{error}</p>}

        <div className="form-actions">
          <button className="btn" type="submit" disabled={saving || uploading}>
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
