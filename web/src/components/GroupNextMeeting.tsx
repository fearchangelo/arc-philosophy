import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../lib/api";
import { isFirstEverRsvp } from "../lib/firstRsvp";
import { addToCalendar } from "../lib/native";
import { publicUrl } from "../lib/platform";
import { localizedPath } from "../lib/share";
import { MeetingActionBar } from "./MeetingActionBar";
import { MeetingCard, RowLink } from "./MeetingCard";
import { hasRsvpOrPlace } from "./RsvpButton";
import type { Chapter, Meeting } from "../lib/types";
import { t } from "../i18n";

// The group page's "Next meeting": the shared meeting card (with the venue
// name under "N going"), "View all upcoming meetings" to the group's Next
// meetings screen, and - for a member - the same "I'm going" bar as the
// other two screens, right under the card, for this next meeting.
export function GroupNextMeeting({ chapter, isMember }: { chapter: Chapter; isMember: boolean }) {
  const navigate = useNavigate();
  const [next, setNext] = useState<Meeting | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const meetings = await api.listMeetings(chapter.id);
      setNext(meetings[0] ?? null);
    } catch {
      setNext(null);
    }
  }, [chapter.id]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  async function handleRsvp() {
    if (!next) return;
    setBusy(true);
    setError(null);
    try {
      if (hasRsvpOrPlace(next)) {
        await api.cancelRsvp(chapter.id, next.date);
      } else {
        const firstEver = await isFirstEverRsvp();
        await api.rsvp(chapter.id, next.date);
        if (firstEver) {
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
    if (!next) return;
    try {
      await addToCalendar({
        title: t("meeting.calendarTitle", { name: chapter.name }),
        date: next.date,
        time: next.time,
        timeZone: chapter.timezone,
        location: next.address,
        url: publicUrl(localizedPath(`/chapters/${chapter.id}/meetings/${next.date}`)),
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : t("meeting.couldNotAddToCalendar"));
    }
  }

  if (next === undefined) return null;
  const ownTopic = next?.materialized ? next.topic : null;

  return (
    <section className="gp-section">
      <h3 className="gp-subtitle">{t("meetings.nextMeeting")}</h3>
      {next ? (
        <MeetingCard
          meeting={next}
          chapter={chapter}
          topicName={ownTopic ?? next.effectiveTopic?.text ?? null}
          topicImageUrl={ownTopic ? null : (next.effectiveTopic?.imageUrl ?? null)}
          linkTo={`/chapters/${chapter.id}/meetings/${next.date}`}
          showLocationLine
          goingNote={
            next.facilitating
              ? t("meeting.youreFacilitating")
              : isMember && next.rsvped
                ? t("meetings.includingYou")
                : undefined
          }
        />
      ) : (
        <p className="muted">{t("meeting.noUpcomingScheduled")}</p>
      )}
      {next && isMember && (
        <MeetingActionBar
          meeting={next}
          busy={busy}
          onRsvp={handleRsvp}
          onAddToCalendar={handleAddToCalendar}
          inline
        />
      )}
      {error && <p className="error">{error}</p>}
      <RowLink to={`/chapters/${chapter.id}/meetings`} icon="calendar">
        <strong>{t("meetings.viewAllUpcoming")}</strong>
      </RowLink>
    </section>
  );
}
