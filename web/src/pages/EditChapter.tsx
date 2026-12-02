import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api, uploadImage } from "../lib/api";
import { decodeClaims, getIdToken, isAdmin as isAdminClaim } from "../lib/auth";
import { GoogleMapsLink } from "../components/GoogleMapsLink";
import { MeetingScheduleSummary } from "../components/MeetingScheduleSummary";
import { RecurrenceFields, type RecurrenceFormState } from "../components/RecurrenceFields";
import { LocationPicker } from "../components/LocationPicker";
import { RsvpSettingsFields } from "../components/RsvpSettingsFields";
import { LANGUAGES, TIMEZONES } from "../lib/formOptions";
import { Markdown } from "../components/Markdown";
import { useFeatureFlags } from "../lib/useFeatureFlags";
import { DEFAULT_RSVP_SETTINGS, type Chapter, type RsvpSettings } from "../lib/types";
import { t } from "../i18n";
import { usePageLoading } from "../lib/pageReady";

// Admins and the group's own Leaders ("Facilitators") - the API enforces
// that (handler.ts's PUT /chapters/{chapterId}). The Active/Inactive
// status stays Admin-only, so a Leader doesn't see that field at all.
export function EditChapter() {
  const { chapterId } = useParams<{ chapterId: string }>();
  const token = getIdToken();
  const admin = token ? isAdminClaim(decodeClaims(token)) : false;
  const navigate = useNavigate();
  const flags = useFeatureFlags();
  const [chapter, setChapter] = useState<Chapter | null>(null);
  const [locating, setLocating] = useState(false);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [uploadingGroupPhoto, setUploadingGroupPhoto] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // The recurring meeting schedule (day/time/cadence) is its own resource,
  // separate from the chapter fields above - a second, more discoverable
  // entry point to exactly the same data as NewMeeting.tsx's "Scheduled
  // Meeting Series" (Leader/Admin in both places), not a duplicate
  // feature. Its own form/save action,
  // not folded into handleSubmit below: saving the chapter fields
  // shouldn't also silently create/overwrite a schedule an Admin never
  // touched.
  const [recurrenceForm, setRecurrenceForm] = useState<RecurrenceFormState>({
    dayOfWeek: "4",
    time: "19:00",
    address: "",
    intervalWeeks: "1",
    startDate: new Date().toISOString().slice(0, 10),
    alternates: false,
    alternateDayOfWeek: "3",
    instructions: "",
  });
  const [seriesSettings, setSeriesSettings] = useState<RsvpSettings>(DEFAULT_RSVP_SETTINGS);
  const [recurrenceLoaded, setRecurrenceLoaded] = useState(false);
  const [savingRecurrence, setSavingRecurrence] = useState(false);
  const [recurrenceStatus, setRecurrenceStatus] = useState<string | null>(null);
  const [recurrenceError, setRecurrenceError] = useState<string | null>(null);

  usePageLoading((!chapter || !recurrenceLoaded) && !error);
  useEffect(() => {
    if (!chapterId) return;
    api
      .getChapter(chapterId)
      .then(setChapter)
      .catch((err: unknown) => setError(String(err)));
  }, [chapterId]);

  useEffect(() => {
    if (!chapterId) return;
    api
      .getRecurrence(chapterId)
      .then((rule) => {
        if (rule) {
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
          setSeriesSettings(rule.rsvpSettings ?? DEFAULT_RSVP_SETTINGS);
        }
      })
      .catch(() => {})
      .finally(() => setRecurrenceLoaded(true));
  }, [chapterId]);

  async function handleSaveRecurrence(e: React.FormEvent) {
    e.preventDefault();
    if (!chapterId) return;
    setSavingRecurrence(true);
    setRecurrenceError(null);
    setRecurrenceStatus(null);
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
        rsvpSettings: seriesSettings,
      });
      setRecurrenceStatus(t("editGroup.scheduleSaved"));
    } catch (err) {
      setRecurrenceError(err instanceof Error ? err.message : t("editGroup.couldNotSaveSchedule"));
    } finally {
      setSavingRecurrence(false);
    }
  }

  function set<K extends keyof Chapter>(key: K, value: Chapter[K]) {
    setChapter((c) => (c ? { ...c, [key]: value } : c));
  }

  async function handleLocate() {
    if (!chapter) return;
    setLocating(true);
    setError(null);
    try {
      const coords = await api.geocode(chapter.city, chapter.country);
      set("lat", coords.lat);
      set("lng", coords.lng);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("editGroup.couldNotLocate"));
    } finally {
      setLocating(false);
    }
  }

  async function handleImageChange(
    e: React.ChangeEvent<HTMLInputElement>,
    field: "logoUrl" | "groupPhotoUrl",
    setUploading: (v: boolean) => void,
  ) {
    const file = e.target.files?.[0];
    if (!file || !chapterId) return;
    setUploading(true);
    setError(null);
    try {
      set(
        field,
        await uploadImage(file, (contentType) =>
          api.getChapterPhotoUploadUrl(chapterId, contentType),
        ),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : t("editGroup.couldNotUploadImage"));
    } finally {
      setUploading(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!chapterId || !chapter) return;
    setSubmitting(true);
    setError(null);
    try {
      await Promise.all([
        api.updateChapter(chapterId, {
          name: chapter.name,
          city: chapter.city,
          country: chapter.country,
          language: chapter.language,
          timezone: chapter.timezone,
          logoUrl: chapter.logoUrl,
          groupPhotoUrl: chapter.groupPhotoUrl,
          lat: chapter.lat,
          lng: chapter.lng,
          defaultMeetingAddress: chapter.defaultMeetingAddress || null,
          meetingInstructions: chapter.meetingInstructions || null,
          description: chapter.description || null,
          stateProvince: chapter.stateProvince || null,
          donationUrl: chapter.donationUrl || null,
        }),
        // Its own endpoint, not part of ChapterEdits (see chapters/repo.ts) -
        // called alongside updateChapter here since this form edits both
        // together, but Admin-only for its own reason (a network-level
        // call, not a per-chapter one) - skipped for a Leader.
        ...(admin ? [api.setChapterStatus(chapterId, chapter.status)] : []),
      ]);
      navigate(`/chapters/${chapterId}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("editGroup.couldNotUpdate"));
      setSubmitting(false);
    }
  }

  if (!chapter) {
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

  return (
    <div className="page">
      <h2>{t("editGroup.title", { name: chapter.name })}</h2>
      <form onSubmit={handleSubmit} className="form-grid">
        <label>
          {t("editGroup.name")}
          <input value={chapter.name} onChange={(e) => set("name", e.target.value)} required />
        </label>
        <label>
          {t("editGroup.city")}
          <input value={chapter.city} onChange={(e) => set("city", e.target.value)} required />
        </label>
        <label>
          {t("editGroup.stateProvince")}
          <input
            value={chapter.stateProvince ?? ""}
            onChange={(e) => set("stateProvince", e.target.value || null)}
          />
        </label>
        <label>
          {t("editGroup.country")}
          <input
            value={chapter.country}
            onChange={(e) => set("country", e.target.value)}
            required
          />
        </label>
        {admin && (
          <label>
            {t("groups.sortStatus")}
            <select
              value={chapter.status}
              onChange={(e) => set("status", e.target.value as Chapter["status"])}
            >
              <option value="active">{t("editGroup.active")}</option>
              <option value="inactive">{t("groups.inactive")}</option>
            </select>
          </label>
        )}
        <label>
          {t("editGroup.language")}
          <select
            value={chapter.language}
            onChange={(e) => set("language", e.target.value)}
            required
          >
            {LANGUAGES.map((l) => (
              <option key={l.code} value={l.code}>
                {l.label}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t("editGroup.timezone")}
          <select
            value={chapter.timezone}
            onChange={(e) => set("timezone", e.target.value)}
            required
          >
            {TIMEZONES.map((tz) => (
              <option key={tz.value} value={tz.value}>
                {tz.label}
              </option>
            ))}
          </select>
        </label>
        <div>
          <p className="hint" style={{ margin: "0 0 6px" }}>
            {t("editGroup.location", { lat: chapter.lat.toFixed(4), lng: chapter.lng.toFixed(4) })}
          </p>
          <button type="button" className="btn outline" onClick={handleLocate} disabled={locating}>
            {locating ? t("editGroup.locating") : t("editGroup.relocate")}
          </button>
        </div>
        <label>
          {t("editGroup.description")}
          <textarea
            value={chapter.description ?? ""}
            onChange={(e) => set("description", e.target.value || null)}
            placeholder={t("editGroup.descriptionPlaceholder")}
            rows={5}
            // The API's own limit (routes/chapters.ts) - stops here
            // instead of failing on Save.
            maxLength={30000}
            style={{
              padding: "11px 14px",
              border: "1px solid var(--line-strong)",
              borderRadius: "var(--radius-sm)",
              background: "var(--surface)",
              fontFamily: "inherit",
              fontSize: "inherit",
              fontWeight: 400,
              textTransform: "none",
              letterSpacing: "normal",
              resize: "vertical",
            }}
          />
        </label>
        {chapter.description && (
          <div>
            <p className="hint" style={{ margin: "-8px 0 6px" }}>
              {t("editGroup.preview")}
            </p>
            <Markdown
              className="chapter-description"
              style={{ margin: 0, maxWidth: "none" }}
              source={chapter.description}
            />
          </div>
        )}
        <div className="form-field">
          {t("editGroup.defaultAddress")}
          <LocationPicker
            chapterId={chapterId ?? ""}
            value={chapter.defaultMeetingAddress ?? ""}
            onChange={(address) => set("defaultMeetingAddress", address || null)}
          />
        </div>
        {chapter.defaultMeetingAddress && (
          <div style={{ margin: "-8px 0 0" }}>
            <GoogleMapsLink address={chapter.defaultMeetingAddress} />
          </div>
        )}
        <label>
          {t("editGroup.instructions")}
          <textarea
            value={chapter.meetingInstructions ?? ""}
            onChange={(e) => set("meetingInstructions", e.target.value || null)}
            placeholder={t("form.instructionsPlaceholder")}
            rows={3}
            style={{
              padding: "11px 14px",
              border: "1px solid var(--line-strong)",
              borderRadius: "var(--radius-sm)",
              background: "var(--surface)",
              fontFamily: "inherit",
              fontSize: "inherit",
              fontWeight: 400,
              textTransform: "none",
              letterSpacing: "normal",
              resize: "vertical",
            }}
          />
        </label>
        {flags.donations && (
          <label>
            {t("editGroup.donationUrl")}
            <input
              value={chapter.donationUrl ?? ""}
              onChange={(e) => set("donationUrl", e.target.value || null)}
              placeholder="https://www.zeffy.com/en-US/donation-form/..."
            />
          </label>
        )}
        <label>
          {t("editGroup.logo")}
          <input
            type="file"
            accept="image/jpeg,image/png"
            onChange={(e) => handleImageChange(e, "logoUrl", setUploadingLogo)}
            disabled={uploadingLogo}
          />
        </label>
        <p className="hint" style={{ margin: "-8px 0 0" }}>
          {t("editGroup.logoHint")}
        </p>
        {uploadingLogo && <p className="hint">{t("common.uploading")}</p>}
        {chapter.logoUrl && (
          <img
            src={chapter.logoUrl}
            alt=""
            style={{ maxWidth: 120, borderRadius: "var(--radius-sm)" }}
          />
        )}
        <label>
          {t("editGroup.groupPhoto")}
          <input
            type="file"
            accept="image/jpeg,image/png"
            onChange={(e) => handleImageChange(e, "groupPhotoUrl", setUploadingGroupPhoto)}
            disabled={uploadingGroupPhoto}
          />
        </label>
        <p className="hint" style={{ margin: "-8px 0 0" }}>
          {t("editGroup.groupPhotoHint")}
        </p>
        {uploadingGroupPhoto && <p className="hint">{t("common.uploading")}</p>}
        {chapter.groupPhotoUrl && (
          <img
            src={chapter.groupPhotoUrl}
            alt=""
            style={{ maxWidth: 200, borderRadius: "var(--radius-sm)" }}
          />
        )}
        <div className="form-actions">
          <button
            className="btn"
            type="submit"
            disabled={submitting || uploadingLogo || uploadingGroupPhoto}
          >
            {submitting ? t("common.saving") : t("common.saveChanges")}
          </button>
          <Link className="btn outline" to={`/chapters/${chapterId}`}>
            {t("common.cancel")}
          </Link>
        </div>
      </form>
      {error && <p className="error">{error}</p>}

      <div className="admin-panel" style={{ marginTop: 24 }}>
        <h3>{t("editGroup.meetingSchedule")}</h3>
        {chapterId && <MeetingScheduleSummary chapterId={chapterId} />}
        {!recurrenceLoaded ? (
          <p className="loading">{t("common.loading")}</p>
        ) : (
          <form onSubmit={handleSaveRecurrence} className="form-grid" style={{ marginTop: 12 }}>
            <RecurrenceFields
              chapterId={chapterId ?? ""}
              form={recurrenceForm}
              onChange={(patch) => setRecurrenceForm((f) => ({ ...f, ...patch }))}
              showInstructions={flags.meetingInstructions}
            />
            <RsvpSettingsFields value={seriesSettings} onChange={setSeriesSettings} />
            <div>
              <button className="btn" type="submit" disabled={savingRecurrence}>
                {savingRecurrence ? t("common.saving") : t("editGroup.saveSchedule")}
              </button>
            </div>
          </form>
        )}
        {recurrenceStatus && (
          <p className="hint" style={{ marginTop: 8 }}>
            {recurrenceStatus}
          </p>
        )}
        {recurrenceError && <p className="error">{recurrenceError}</p>}
      </div>
    </div>
  );
}
