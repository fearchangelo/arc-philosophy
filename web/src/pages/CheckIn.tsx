import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { api } from "../lib/api";
import { formatMeetingDate } from "../lib/formatMeeting";
import { recordPill } from "../lib/rsvpHistory";
import type { Chapter, CheckInData, CheckInPerson } from "../lib/types";
import { t } from "../i18n";
import { BackLink } from "../components/BackLink";
import { usePageLoading } from "../lib/pageReady";

type Outcome = "no_show" | "excused" | "here";

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join("");
}

// The at-the-door checklist for a meeting with check-in on (RsvpSettings.
// checkIn): one big tap per person going, waitlisters and walk-ins can be
// added, then "Finish check-in" flags whoever's left - no-show unless a
// Facilitator marks them excused or "was here" - and the headcount
// becomes the meeting's attendance. Facilitators/Admins only.
export function CheckIn() {
  const { chapterId, date } = useParams<{ chapterId: string; date: string }>();
  const navigate = useNavigate();
  const [chapter, setChapter] = useState<Chapter | null>(null);
  const [data, setData] = useState<CheckInData | null>(null);
  const [query, setQuery] = useState("");
  const [walkIn, setWalkIn] = useState("");
  const [step, setStep] = useState<"list" | "finish">("list");
  const [outcomes, setOutcomes] = useState<Record<string, Outcome>>({});
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState<{ attendanceCount: number; noShows: number } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    if (!chapterId || !date) return;
    api
      .getCheckIn(chapterId, date)
      .then(setData)
      .catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)));
  }, [chapterId, date]);

  usePageLoading(!data && !error);
  useEffect(() => {
    if (!chapterId) return;
    api
      .getChapter(chapterId)
      .then(setChapter)
      .catch(() => {});
    load();
  }, [chapterId, load]);

  const isHere = (p: CheckInPerson) => p.status === "here";

  async function toggle(person: CheckInPerson) {
    if (!chapterId || !date || !data) return;
    const here = !isHere(person);
    // Optimistic - a tap at the door should feel instant.
    const flip = (list: CheckInPerson[]) =>
      list.map((p) =>
        p.userId === person.userId ? { ...p, status: here ? ("here" as const) : null } : p,
      );
    setData({
      ...data,
      going: flip(data.going),
      waitlist: flip(data.waitlist),
      walkIns: flip(data.walkIns),
    });
    try {
      await api.setCheckedIn(chapterId, date, person.userId, here);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      load();
    }
  }

  async function addWalkIn() {
    if (!chapterId || !date || !walkIn) return;
    try {
      await api.setCheckedIn(chapterId, date, walkIn, true);
      setWalkIn("");
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  const filter = (list: CheckInPerson[]) =>
    list.filter((p) => p.userName.toLowerCase().includes(query.trim().toLowerCase()));

  const hereCount = useMemo(
    () =>
      data
        ? [...data.going, ...data.waitlist, ...data.walkIns].filter((p) => p.status === "here")
            .length
        : 0,
    [data],
  );
  const notHere = data?.going.filter((p) => !isHere(p)) ?? [];

  function startFinish() {
    // Anyone already flagged keeps that; the rest start as no-shows.
    setOutcomes(
      Object.fromEntries(
        notHere.map((p) => [p.userId, p.status === "excused" ? "excused" : "no_show"]),
      ) as Record<string, Outcome>,
    );
    setStep("finish");
  }

  async function handleFinish() {
    if (!chapterId || !date) return;
    setSaving(true);
    setError(null);
    try {
      setDone(await api.finishCheckIn(chapterId, date, outcomes));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  }

  const meetingPath = `/chapters/${chapterId}/meetings/${date}`;

  const row = (p: CheckInPerson) => {
    const pill = recordPill(p.summary);
    return (
      <li key={p.userId}>
        <button
          type="button"
          className="checkin-row"
          aria-pressed={isHere(p)}
          onClick={() => toggle(p)}
        >
          <span className="checkin-avatar" aria-hidden="true">
            {initials(p.userName)}
          </span>
          <span className="who">
            <strong>{p.userName}</strong>
            <span className={`record-pill ${pill.tone}`}>{pill.text}</span>
          </span>
          <span className="checkin-tick" aria-hidden="true">
            {isHere(p) && (
              <svg
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="3"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M5 12l5 5L20 7" />
              </svg>
            )}
          </span>
        </button>
      </li>
    );
  };

  return (
    <div className="page" style={{ maxWidth: 640 }}>
      <BackLink to={meetingPath} style={{ display: "inline-block" }} />
      <h2 style={{ marginBottom: 0 }}>
        {step === "list" ? t("checkIn.title") : t("checkIn.finishTitle")}
      </h2>
      {chapter && date && (
        <p className="hint" style={{ marginTop: 4 }}>
          {chapter.name} · {formatMeetingDate(date)}
        </p>
      )}
      {error && <p className="error">{error}</p>}
      {!data && !error && <p className="loading">{t("common.loading")}</p>}

      {data && !data.settings.checkIn && <p className="muted">{t("checkIn.notOn")}</p>}

      {data && data.settings.checkIn && step === "list" && (
        <>
          {data.finishedAt && <p className="hint">{t("checkIn.alreadyFinished")}</p>}
          <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between" }}>
            <span>
              <strong style={{ fontFamily: "var(--font-display)", fontSize: 28 }}>
                {hereCount}
              </strong>{" "}
              <span className="muted">{t("checkIn.ofHere", { total: data.going.length })}</span>
            </span>
            <span className="hint">{t("checkIn.tapHint")}</span>
          </div>
          <div className="checkin-progress" aria-hidden="true">
            <div
              style={{
                width: `${data.going.length ? Math.min(100, (hereCount / data.going.length) * 100) : 0}%`,
              }}
            />
          </div>
          <input
            aria-label={t("checkIn.find")}
            placeholder={t("checkIn.find")}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            style={{ width: "100%", marginBottom: 16 }}
          />

          <h3>
            {t("rsvpQueue.going")} · {data.going.length}
          </h3>
          {data.going.length === 0 && <p className="muted">{t("meeting.noRsvps")}</p>}
          <ul className="checkin-list">{filter(data.going).map(row)}</ul>

          {data.waitlist.length > 0 && (
            <>
              <h3>{t("checkIn.waitlistCame")}</h3>
              <ul className="checkin-list">{filter(data.waitlist).map(row)}</ul>
            </>
          )}

          {data.walkIns.length > 0 && (
            <>
              <h3>{t("checkIn.walkIns")}</h3>
              <ul className="checkin-list">{filter(data.walkIns).map(row)}</ul>
            </>
          )}

          {data.others.length > 0 && (
            <div className="inline-form" style={{ marginBottom: 24 }}>
              <select
                aria-label={t("checkIn.addWalkIn")}
                value={walkIn}
                onChange={(e) => setWalkIn(e.target.value)}
              >
                <option value="">{t("checkIn.pickWalkIn")}</option>
                {data.others.map((o) => (
                  <option key={o.userId} value={o.userId}>
                    {o.userName}
                  </option>
                ))}
              </select>
              <button type="button" className="btn outline" disabled={!walkIn} onClick={addWalkIn}>
                {t("checkIn.addWalkIn")}
              </button>
            </div>
          )}

          <button type="button" className="btn" style={{ width: "100%" }} onClick={startFinish}>
            {t("checkIn.finish")}
          </button>
        </>
      )}

      {data && data.settings.checkIn && step === "finish" && (
        <>
          <div className="stats">
            <div className="stat">
              <div className="num">{data.going.length - notHere.length}</div>
              <div className="label">{t("checkIn.ofRsvpsCame", { total: data.going.length })}</div>
            </div>
            <div className="stat">
              <div className="num">+{hereCount - (data.going.length - notHere.length)}</div>
              <div className="label">{t("checkIn.waitlistAndWalkIns")}</div>
            </div>
            <div className="stat">
              <div className="num">
                {hereCount + Object.values(outcomes).filter((o) => o === "here").length}
              </div>
              <div className="label">{t("checkIn.totalAttendance")}</div>
            </div>
          </div>

          <div className="admin-panel">
            <h3>{t("checkIn.didntCheckIn", { count: notHere.length })}</h3>
            <p className="hint" style={{ marginTop: -6 }}>
              {t("checkIn.flagHint")}
            </p>
            {notHere.length === 0 && <p className="muted">{t("checkIn.everyoneCame")}</p>}
            <ul className="checkin-list" style={{ marginBottom: 0 }}>
              {notHere.map((p) => {
                const pill = recordPill(p.summary);
                const choice = outcomes[p.userId] ?? "no_show";
                const pick = (o: Outcome) => setOutcomes((prev) => ({ ...prev, [p.userId]: o }));
                return (
                  <li
                    key={p.userId}
                    style={{
                      border: "1px solid var(--line)",
                      borderRadius: "var(--radius-md)",
                      padding: 12,
                    }}
                  >
                    <strong>{p.userName}</strong>{" "}
                    <span className={`record-pill ${pill.tone}`}>{pill.text}</span>
                    <div className="outcome-choices" role="radiogroup" aria-label={p.userName}>
                      <button
                        type="button"
                        role="radio"
                        className="no-show"
                        aria-checked={choice === "no_show"}
                        onClick={() => pick("no_show")}
                      >
                        {t("checkIn.noShow")}
                      </button>
                      <button
                        type="button"
                        role="radio"
                        aria-checked={choice === "excused"}
                        onClick={() => pick("excused")}
                      >
                        {t("checkIn.excused")}
                      </button>
                      <button
                        type="button"
                        role="radio"
                        aria-checked={choice === "here"}
                        onClick={() => pick("here")}
                      >
                        {t("checkIn.wasHere")}
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>

          <p className="hint">{t("checkIn.attendanceNote")}</p>
          <div className="form-actions">
            <button type="button" className="btn" disabled={saving} onClick={handleFinish}>
              {saving
                ? t("common.saving")
                : t("checkIn.save", {
                    count: Object.values(outcomes).filter((o) => o === "no_show").length,
                  })}
            </button>
            <button type="button" className="btn outline" onClick={() => setStep("list")}>
              {t("checkIn.backToList")}
            </button>
          </div>
        </>
      )}

      {done && (
        <div className="modal-backdrop">
          <div
            className="modal-card"
            role="alertdialog"
            aria-modal="true"
            aria-label={t("checkIn.saved")}
          >
            <p className="modal-message">
              {t("checkIn.savedDetail", {
                attendance: done.attendanceCount,
                noShows: done.noShows,
              })}
            </p>
            <div className="modal-actions">
              <button type="button" className="btn" onClick={() => navigate(meetingPath)}>
                {t("common.ok")}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
