import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { api } from "../lib/api";
import { decodeClaims, getIdToken, isAdmin as isAdminClaim } from "../lib/auth";
import { useFeatureFlags } from "../lib/useFeatureFlags";
import { useTopicCatalog } from "../lib/useTopicCatalog";
import { RecurrenceFields, type RecurrenceFormState } from "../components/RecurrenceFields";
import { TopicCombobox } from "../components/TopicCombobox";
import { LocationPicker } from "../components/LocationPicker";
import { RsvpSettingsFields } from "../components/RsvpSettingsFields";
import { DEFAULT_RSVP_SETTINGS, type RsvpSettings } from "../lib/types";
import { t } from "../i18n";
import { usePageLoading } from "../lib/pageReady";

type Kind = "series" | "oneOff";

function blankRecurrence(address = ""): RecurrenceFormState {
  return {
    dayOfWeek: "4",
    time: "19:00",
    address,
    intervalWeeks: "1",
    startDate: new Date().toISOString().slice(0, 10),
    alternates: false,
    alternateDayOfWeek: "3",
    instructions: "",
  };
}

function blankOneOff(address = "") {
  return { date: "", time: "19:00", address, topic: "", instructions: "" };
}

// "Create meeting" - reached from the Meetings page (AdminMeetingsView.tsx,
// MyMeetings.tsx) and a group page's MeetingsPanel.tsx, which preselects
// its group via ?chapter=<id>. One page for both kinds: a recurring
// series (the chapter's single recurrence rule - the same one
// EditChapter.tsx's "Meeting Schedule" edits) or a one-off meeting.
// The group picker lists the groups this caller Facilitates, or every
// group for an Admin; the API enforces the same (requireLeaderOrAdmin).
export function NewMeeting() {
  const token = getIdToken();
  const admin = token ? isAdminClaim(decodeClaims(token)) : false;
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const flags = useFeatureFlags();
  const catalog = useTopicCatalog();
  const [groups, setGroups] = useState<Array<{ id: string; name: string }> | null>(null);
  const [chapterId, setChapterId] = useState(params.get("chapter") ?? "");
  // Back to the group this was started from, else My Meetings.
  const cancelPath = params.get("chapter")
    ? `/chapters/${params.get("chapter")}`
    : "/meetings/mine";
  const [kind, setKind] = useState<Kind>("oneOff");
  const [recurrenceForm, setRecurrenceForm] = useState<RecurrenceFormState>(blankRecurrence());
  const [oneOffForm, setOneOffForm] = useState(blankOneOff());
  const [seriesSettings, setSeriesSettings] = useState<RsvpSettings>(DEFAULT_RSVP_SETTINGS);
  const [oneOffSettings, setOneOffSettings] = useState<RsvpSettings>(DEFAULT_RSVP_SETTINGS);
  const [submitting, setSubmitting] = useState(false);
  const [success, setSuccess] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  usePageLoading(!groups && !error);
  useEffect(() => {
    const load = admin
      ? api.listChapters()
      : api.getMyLeaderships().then((ids) => Promise.all(ids.map((id) => api.getChapter(id))));
    load
      .then((list) =>
        setGroups(
          list
            .map((c) => ({ id: c.id, name: c.name }))
            .sort((a, b) => a.name.localeCompare(b.name)),
        ),
      )
      .catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)));
  }, [admin]);

  // A preselected group the caller can't schedule for (stale link, or no
  // longer its Facilitator) falls back to "pick one" rather than a
  // selection the API would refuse.
  useEffect(() => {
    if (groups && chapterId && !groups.some((g) => g.id === chapterId)) setChapterId("");
  }, [groups, chapterId]);

  // Switching groups starts both forms over from that group's own
  // defaults: its default meeting address, and its saved recurrence (so
  // editing an existing series starts from what's actually saved).
  useEffect(() => {
    if (!chapterId) return;
    let stale = false;
    Promise.all([api.getChapter(chapterId), api.getRecurrence(chapterId).catch(() => null)])
      .then(([chapter, rule]) => {
        if (stale) return;
        const address = chapter.defaultMeetingAddress ?? "";
        setOneOffForm(blankOneOff(address));
        setOneOffSettings(DEFAULT_RSVP_SETTINGS);
        setSeriesSettings(rule?.rsvpSettings ?? DEFAULT_RSVP_SETTINGS);
        setRecurrenceForm(
          rule
            ? {
                dayOfWeek: String(rule.dayOfWeek),
                time: rule.time,
                address: rule.address,
                intervalWeeks: String(rule.intervalWeeks ?? 1),
                startDate: rule.startDate ?? new Date().toISOString().slice(0, 10),
                alternates: rule.alternateDayOfWeek != null,
                alternateDayOfWeek: String(rule.alternateDayOfWeek ?? 3),
                instructions: rule.instructions ?? "",
              }
            : blankRecurrence(address),
        );
      })
      .catch(() => {});
    return () => {
      stale = true;
    };
  }, [chapterId]);

  async function handleSaveSeries(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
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
      setSuccess(t("newMeeting.seriesSaved"));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("meetings.couldNotSetRecurring"));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCreateOneOff(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      await api.createMeeting(
        chapterId,
        oneOffForm.date,
        oneOffForm.time,
        oneOffForm.address,
        oneOffForm.topic || undefined,
        oneOffForm.instructions || null,
        oneOffSettings,
      );
      setSuccess(t("newMeeting.created"));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("meetings.couldNotCreate"));
    } finally {
      setSubmitting(false);
    }
  }

  if (!groups) {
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
      <h2>{t("newMeeting.title")}</h2>

      <div className="form-grid" style={{ marginBottom: 18 }}>
        <label>
          {t("group.group")}
          <select value={chapterId} onChange={(e) => setChapterId(e.target.value)} required>
            <option value="" disabled>
              {t("newMeeting.pickGroup")}
            </option>
            {groups.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="pill-row" role="tablist">
        {(["series", "oneOff"] as const).map((k) => (
          <button
            key={k}
            type="button"
            role="tab"
            aria-selected={kind === k}
            className={`pill${kind === k ? " active" : ""}`}
            style={{ cursor: "pointer" }}
            onClick={() => {
              setKind(k);
              setError(null);
            }}
          >
            {k === "series" ? t("newMeeting.series") : t("meetings.oneOff")}
          </button>
        ))}
      </div>

      {kind === "series" ? (
        <form className="form-grid" onSubmit={handleSaveSeries}>
          <p className="hint" style={{ margin: 0 }}>
            {t("newMeeting.seriesHint")}
          </p>
          <RecurrenceFields
            chapterId={chapterId}
            form={recurrenceForm}
            onChange={(patch) => setRecurrenceForm((f) => ({ ...f, ...patch }))}
            showInstructions={flags.meetingInstructions}
          />
          <RsvpSettingsFields value={seriesSettings} onChange={setSeriesSettings} />
          <div className="form-actions">
            <button className="btn" type="submit" disabled={!chapterId || submitting}>
              {submitting ? t("common.saving") : t("common.save")}
            </button>
            <Link className="btn outline" to={cancelPath}>
              {t("common.cancel")}
            </Link>
          </div>
        </form>
      ) : (
        <form className="form-grid" onSubmit={handleCreateOneOff}>
          <div className="form-pair">
            <label>
              {t("form.date")}
              <input
                type="date"
                value={oneOffForm.date}
                onChange={(e) => setOneOffForm((f) => ({ ...f, date: e.target.value }))}
                required
              />
            </label>
            <label>
              {t("form.time")}
              <input
                type="time"
                value={oneOffForm.time}
                onChange={(e) => setOneOffForm((f) => ({ ...f, time: e.target.value }))}
                required
              />
            </label>
          </div>
          <div className="form-field">
            {t("form.address")}
            <LocationPicker
              chapterId={chapterId}
              value={oneOffForm.address}
              onChange={(address) => setOneOffForm((f) => ({ ...f, address }))}
              required
            />
          </div>
          <label>
            {t("form.topicOptional")}
            <TopicCombobox
              value={oneOffForm.topic}
              onChange={(v) => setOneOffForm((f) => ({ ...f, topic: v }))}
              topics={catalog}
              placeholder={t("form.topicPlaceholder")}
            />
          </label>
          {flags.meetingInstructions && (
            <label>
              {t("form.instructionsOptional")}
              <input
                placeholder={t("form.instructionsPlaceholder")}
                value={oneOffForm.instructions}
                onChange={(e) => setOneOffForm((f) => ({ ...f, instructions: e.target.value }))}
              />
            </label>
          )}
          <RsvpSettingsFields value={oneOffSettings} onChange={setOneOffSettings} />
          <div className="form-actions">
            <button className="btn" type="submit" disabled={!chapterId || submitting}>
              {submitting ? t("common.saving") : t("newMeeting.create")}
            </button>
            <Link className="btn outline" to={cancelPath}>
              {t("common.cancel")}
            </Link>
          </div>
        </form>
      )}
      {error && <p className="error">{error}</p>}

      {success && (
        <div className="modal-backdrop">
          <div className="modal-card" role="alertdialog" aria-modal="true" aria-label={success}>
            <p className="modal-message">{success}</p>
            <div className="modal-actions">
              <button
                className="btn"
                type="button"
                onClick={() => navigate(`/chapters/${chapterId}`)}
              >
                {t("common.ok")}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
