import { useCallback, useEffect, useRef, useState } from "react";
import { InProgressCheckIn } from "../components/InProgressCheckIn";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { api } from "../lib/api";
import { isFirstEverRsvp } from "../lib/firstRsvp";
import { addToCalendar } from "../lib/native";
import { publicUrl } from "../lib/platform";
import { localizedPath } from "../lib/share";
import { decodeClaims, getIdToken, isAdmin as isAdminClaim } from "../lib/auth";
import { usePageLoading } from "../lib/pageReady";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { hasRsvpOrPlace } from "../components/RsvpButton";
import { RsvpListDisclosure } from "../components/UpcomingMeetingsList";
import type { Chapter, Meeting } from "../lib/types";
import { MeetingActionBar, rsvpHint } from "../components/MeetingActionBar";
import { BackLink } from "../components/BackLink";
import { GroupTitle, MeetingCard, RowLink } from "../components/MeetingCard";
import { locale, t } from "../i18n";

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

  const refresh = useCallback(async () => {
    if (!chapterId) return;
    try {
      setMeetings(await api.listMeetings(chapterId));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("meetings.couldNotLoad"));
    }
  }, [chapterId]);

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
    // token/admin come from the stored session and only change with it.
  }, [chapterId, refresh, token, admin]);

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
    // Only the date matters; `selected` itself is a fresh object every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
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

  const topicName =
    (selected?.materialized ? selected.topic : null) ?? selected?.effectiveTopic?.text ?? null;
  // Its own topic has no picture in this list; the week's topic does.
  const topicImageUrl =
    selected && !(selected.materialized && selected.topic)
      ? (selected.effectiveTopic?.imageUrl ?? null)
      : null;
  const hint = selected && member ? rsvpHint(selected) : null;

  return (
    <div className="page cm-page">
      <BackLink to={`/chapters/${chapterId}`} />
      {chapter && (
        <div className="gp-section">
          <GroupTitle chapter={chapter} />
          <h3 className="gp-subtitle">{t("meetings.nextMeetings")}</h3>
        </div>
      )}

      {chapter && (
        <InProgressCheckIn
          chapterId={chapter.id}
          timeZone={chapter.timezone}
          canModerate={canModerate}
        />
      )}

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
        <MeetingCard
          meeting={selected}
          chapter={chapter}
          topicName={topicName}
          topicImageUrl={topicImageUrl}
          linkTo={`/chapters/${chapterId}/meetings/${selected.date}`}
          showVenue
          goingNote={
            selected.facilitating
              ? t("meeting.youreFacilitating")
              : member && selected.rsvped
                ? t("meetings.includingYou")
                : undefined
          }
          footer={hint && <p className="hint">{hint}</p>}
        />
      )}

      {selected && (
        <MeetingActionBar
          meeting={selected}
          busy={busy}
          onRsvp={handleRsvp}
          onAddToCalendar={handleAddToCalendar}
          calendarDisabled={!chapter}
          inline
          instead={
            member === false ? (
              <Link className="btn cm-main" to={`/chapters/${chapterId}`}>
                {t("meetings.joinGroupToRsvp")}
              </Link>
            ) : undefined
          }
        />
      )}
      {error && <p className="error">{error}</p>}

      <RowLink to="/guide" icon="info">
        <strong>{t("meetings.firstTime")}</strong> {t("meetings.howItWorks")}
      </RowLink>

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
