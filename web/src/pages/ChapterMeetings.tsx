import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { api } from "../lib/api";
import { isFirstEverRsvp } from "../lib/firstRsvp";
import { formatTime12h } from "../lib/formatMeeting";
import { addToCalendar } from "../lib/native";
import { publicUrl } from "../lib/platform";
import { localizedPath } from "../lib/share";
import { decodeClaims, getIdToken, isAdmin as isAdminClaim } from "../lib/auth";
import { usePageLoading } from "../lib/pageReady";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { hasRsvpOrPlace } from "../components/RsvpButton";
import { RsvpListDisclosure } from "../components/UpcomingMeetingsList";
import type { Chapter, Meeting } from "../lib/types";
import { locale, t, tn } from "../i18n";

function utcDate(date: string): Date {
  return new Date(`${date}T00:00:00Z`);
}

function dateParts(date: string) {
  const d = utcDate(date);
  const opts = { timeZone: "UTC" } as const;
  return {
    mon: d.toLocaleDateString(locale(), { ...opts, month: "short" }),
    day: d.toLocaleDateString(locale(), { ...opts, day: "numeric" }),
    dow: d.toLocaleDateString(locale(), { ...opts, weekday: "short" }),
  };
}

// "Thursday · October 22 · 6:30 PM" - shown in accent caps on the card.
function whenLine(meeting: Meeting): string {
  const d = utcDate(meeting.date);
  const weekday = d.toLocaleDateString(locale(), { timeZone: "UTC", weekday: "long" });
  const monthDay = d.toLocaleDateString(locale(), {
    timeZone: "UTC",
    month: "long",
    day: "numeric",
  });
  return `${weekday} · ${monthDay} · ${formatTime12h(meeting.time)}`;
}

// A group's upcoming meetings as their own screen (/chapters/:id/meetings,
// opened from the group page): a horizontally scrolling strip of dates,
// one card for the selected meeting, and a sticky action bar above the
// tab bar for RSVPing to it. Same data and RSVP rules as the group page's
// old Meetings panel (MeetingsPanel.tsx) - only the layout is new.
// ?date= preselects a meeting (the group page's schedule row).
export function ChapterMeetings() {
  const { chapterId } = useParams<{ chapterId: string }>();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const token = getIdToken();
  const claims = token ? decodeClaims(token) : null;
  const admin = claims ? isAdminClaim(claims) : false;
  const [chapter, setChapter] = useState<Chapter | null>(null);
  const [meetings, setMeetings] = useState<Meeting[] | null>(null);
  const [member, setMember] = useState<boolean | null>(null);
  const [canModerate, setCanModerate] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmingCancel, setConfirmingCancel] = useState(false);
  const [canceling, setCanceling] = useState(false);
  const stripRef = useRef<HTMLDivElement>(null);

  async function refresh() {
    if (!chapterId) return;
    try {
      setMeetings(await api.listMeetings(chapterId));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("meetings.couldNotLoad"));
    }
  }

  usePageLoading(!meetings && !error);
  useEffect(() => {
    if (!chapterId) return;
    refresh();
    api
      .getChapter(chapterId)
      .then(setChapter)
      .catch(() => {});
    if (token) {
      // 404 when not a member.
      api
        .getMyMembership(chapterId)
        .then((m) => {
          setMember(true);
          setCanModerate(admin || m.role === "leader");
        })
        .catch(() => {
          setMember(false);
          setCanModerate(admin);
        });
    } else {
      setMember(false);
    }
  }, [chapterId]);

  const wanted = params.get("date");
  const selected =
    meetings?.find((m) => m.date === wanted) ??
    (meetings && meetings.length > 0 ? meetings[0] : null);

  // Keep the selected date tile in view in the strip.
  useEffect(() => {
    if (!selected) return;
    stripRef.current
      ?.querySelector(`[data-date="${selected.date}"]`)
      ?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [selected?.date]);

  function pick(date: string) {
    setParams({ date }, { replace: true });
  }

  async function handleRsvp() {
    if (!chapterId || !selected) return;
    setBusy(true);
    setError(null);
    try {
      if (hasRsvpOrPlace(selected)) {
        await api.cancelRsvp(chapterId, selected.date);
      } else {
        const firstEver = await isFirstEverRsvp();
        await api.rsvp(chapterId, selected.date);
        if (firstEver) {
          // First RSVP ever -> Home's "Get Started" checklist, same as the
          // group page's meetings panel.
          navigate("/");
          return;
        }
      }
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("meeting.couldNotUpdateRsvp"));
    } finally {
      setBusy(false);
    }
  }

  async function handleDecline() {
    if (!chapterId || !selected) return;
    try {
      await api.declineRsvp(chapterId, selected.date);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("meeting.couldNotUpdateRsvp"));
    }
  }

  async function handleAddToCalendar() {
    if (!chapterId || !selected || !chapter) return;
    try {
      await addToCalendar({
        title: t("meeting.calendarTitle", { name: chapter.name }),
        date: selected.date,
        time: selected.time,
        timeZone: chapter.timezone,
        location: selected.address,
        url: publicUrl(localizedPath(`/chapters/${chapterId}/meetings/${selected.date}`)),
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : t("meeting.couldNotAddToCalendar"));
    }
  }

  async function handleCancelMeeting() {
    if (!chapterId || !selected) return;
    setCanceling(true);
    try {
      await api.cancelMeeting(chapterId, selected.date);
      setConfirmingCancel(false);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("meeting.couldNotCancel"));
    } finally {
      setCanceling(false);
    }
  }

  const topic =
    (selected?.materialized ? selected.topic : null) ?? selected?.effectiveTopic?.text ?? null;
  const venue = selected?.locationName ?? selected?.address ?? "";
  // Under the venue name, one per line: its street address (when the venue
  // has a name of its own), then any directions/notes ("Near Fatburger").
  const notes = [
    selected?.locationName ? selected.address : null,
    chapter?.meetingInstructions,
    selected?.instructions,
  ].filter(Boolean) as string[];
  const directionsUrl = selected
    ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(selected.address)}`
    : "#";

  // The action bar's main button - the same states as RsvpButton.tsx.
  let action: { label: string; going?: boolean; outline?: boolean; disabled?: boolean } | null =
    null;
  let hint: string | null = null;
  if (selected && member && !selected.facilitating) {
    if (selected.waitlistPosition !== null) {
      action = { label: t("rsvp.leaveWaitlist"), outline: true };
      hint = t("rsvp.onWaitlist", { position: selected.waitlistPosition });
    } else if (selected.rsvped) {
      action = { label: t("meetings.goingCancel"), going: true };
    } else if (selected.rsvpsClosed) {
      action = { label: t("rsvp.closed"), disabled: true };
    } else if (selected.spotsLeft === 0) {
      action = selected.rsvpSettings.waitlist
        ? { label: t("rsvp.joinWaitlist") }
        : { label: t("rsvp.full"), disabled: true };
      if (selected.rsvpSettings.waitlist) hint = tn("rsvp.fullWaiting", selected.waitlistCount);
    } else {
      action = { label: t("meetings.imGoing") };
      if (selected.spotsLeft !== null) hint = tn("rsvp.spotsLeft", selected.spotsLeft);
    }
  }
  const answered = selected ? hasRsvpOrPlace(selected) : false;
  if (selected && !answered && selected.declined) hint = t("rsvp.youreNotGoing");
  const canDecline =
    Boolean(selected && member && !selected.facilitating) &&
    !answered &&
    !selected?.declined &&
    !selected?.rsvpsClosed;

  return (
    <div className="page cm-page">
      <div className="cm-title-row">
        <h2>{t("nav.meetings")}</h2>
        <Link to="/guide">{t("meetings.newHereShort")}</Link>
      </div>
      {chapter && <p className="cm-group">{chapter.name}</p>}

      {meetings && meetings.length === 0 && (
        <p className="muted">{t("meeting.noUpcomingScheduled")}</p>
      )}

      {meetings && meetings.length > 0 && (
        <div className="cm-strip" ref={stripRef} role="tablist">
          {meetings.map((m) => {
            const p = dateParts(m.date);
            const isSel = m.date === selected?.date;
            return (
              <button
                key={m.date}
                type="button"
                role="tab"
                data-date={m.date}
                aria-selected={isSel}
                className={isSel ? "cm-tile selected" : "cm-tile"}
                onClick={() => pick(m.date)}
              >
                <span>{p.mon}</span>
                <strong>{p.day}</strong>
                <span>{p.dow}</span>
              </button>
            );
          })}
        </div>
      )}

      {selected && (
        <article className="cm-card">
          <div className="cm-card-top">
            <div className="cm-when">{whenLine(selected)}</div>
            <Link className="cm-topic" to={`/chapters/${chapterId}/meetings/${selected.date}`}>
              {topic ?? t("meeting.toBeAnnounced")}
            </Link>
            <div className="cm-going">
              {selected.rsvpCount > 0 && (
                <span className="cm-avatars" aria-hidden="true">
                  {Array.from({ length: Math.min(3, selected.rsvpCount) }, (_, i) => (
                    <span key={i} style={{ background: `var(--avatar-${i})` }} />
                  ))}
                </span>
              )}
              <span>
                <strong>{tn("meetings.going", selected.rsvpCount)}</strong>
                {member && !selected.facilitating && (
                  <>
                    {" · "}
                    {selected.rsvped ? t("meetings.includingYou") : t("meetings.joinThem")}
                  </>
                )}
                {selected.facilitating && <> · {t("meeting.youreFacilitating")}</>}
              </span>
            </div>
            {hint && <p className="hint cm-hint">{hint}</p>}
            {canDecline && (
              <button type="button" className="link-btn cm-decline" onClick={handleDecline}>
                {t("rsvp.notGoing")}
              </button>
            )}
          </div>

          <div className="cm-map">
            <iframe
              title={t("meeting.mapFor", { address: selected.address })}
              src={`https://www.google.com/maps?q=${encodeURIComponent(selected.address)}&output=embed`}
              loading="lazy"
              referrerPolicy="no-referrer-when-downgrade"
            />
          </div>

          <div className="cm-venue">
            <div>
              <strong>{venue}</strong>
              {notes.map((line, i) => (
                <span key={i} style={{ whiteSpace: "pre-line" }}>
                  {line}
                </span>
              ))}
            </div>
            <a className="cm-directions" href={directionsUrl} target="_blank" rel="noreferrer">
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="m3 11 19-9-9 19-2-8-8-2z" />
              </svg>
              {t("meetings.directions")}
            </a>
          </div>
        </article>
      )}

      <Link className="cm-guide" to="/guide">
        <svg viewBox="0 0 24 24" aria-hidden="true" className="cm-guide-icon">
          <circle cx="12" cy="12" r="9" />
          <path d="M12 16v-4M12 8h.01" />
        </svg>
        <span>
          <strong>{t("meetings.firstTime")}</strong> {t("meetings.howItWorks")}
        </span>
        <svg viewBox="0 0 24 24" aria-hidden="true" className="cm-guide-chevron">
          <path d="m9 6 6 6-6 6" />
        </svg>
      </Link>

      {/* Facilitator/Admin tools for the selected meeting - unchanged. */}
      {canModerate && selected && chapterId && (
        <div className="cm-moderate">
          <RsvpListDisclosure key={selected.date} chapterId={chapterId} meeting={selected} />
          {selected.materialized && (
            <button
              className="text-btn"
              style={{ color: "var(--danger)" }}
              onClick={() => setConfirmingCancel(true)}
            >
              {t("meeting.cancelThis")}
            </button>
          )}
          <div className="cm-moderate-links">
            <Link className="btn" to={`/meetings/new?chapter=${chapterId}`}>
              {t("newMeeting.button")}
            </Link>
            <Link className="btn outline" to={`/chapters/${chapterId}/rsvp-report`}>
              {t("rsvpQueue.reliabilityReport")}
            </Link>
          </div>
        </div>
      )}

      {error && <p className="error">{error}</p>}

      {selected && (
        <div className="cm-actionbar">
          {member === false ? (
            <Link className="btn cm-main" to={`/chapters/${chapterId}`}>
              {t("meetings.joinGroupToRsvp")}
            </Link>
          ) : selected.facilitating ? (
            <span className="cm-main cm-facilitating">{t("meeting.youreFacilitating")}</span>
          ) : action ? (
            <button
              type="button"
              className={
                action.going
                  ? "cm-main cm-going-btn"
                  : action.outline
                    ? "btn outline cm-main"
                    : "btn cm-main"
              }
              onClick={handleRsvp}
              disabled={busy || action.disabled}
            >
              {action.going && (
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M20 6 9 17l-5-5" />
                </svg>
              )}
              {action.label}
            </button>
          ) : (
            <span className="cm-main" />
          )}
          <button
            type="button"
            className="cm-calendar"
            onClick={handleAddToCalendar}
            aria-label={t("meeting.addToCalendar")}
            title={t("meeting.addToCalendar")}
            disabled={!chapter}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <rect x="3" y="5" width="18" height="16" rx="2" />
              <path d="M16 3v4M8 3v4M3 10h18M12 14v4M10 16h4" />
            </svg>
          </button>
        </div>
      )}

      <ConfirmDialog
        open={confirmingCancel}
        message={t("meeting.cancelConfirm")}
        confirmLabel={canceling ? t("meeting.canceling") : t("meeting.cancelMeeting")}
        danger
        busy={canceling}
        onConfirm={handleCancelMeeting}
        onCancel={() => setConfirmingCancel(false)}
      />
    </div>
  );
}
