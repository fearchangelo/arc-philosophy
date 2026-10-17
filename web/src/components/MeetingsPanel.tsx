import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api } from "../lib/api";
import { isFirstEverRsvp } from "../lib/firstRsvp";
import { UpcomingMeetingsList } from "./UpcomingMeetingsList";
import { hasRsvpOrPlace } from "./RsvpButton";
import type { Meeting } from "../lib/types";
import { t } from "../i18n";
import { usePageLoading } from "../lib/pageReady";

export function MeetingsPanel({
  chapterId,
  canModerate,
  instructions,
}: {
  chapterId: string;
  canModerate: boolean;
  /** Chapter.meetingInstructions - passed down once ChapterChat.tsx's own
   *  chapter fetch resolves, which is usually after this component has
   *  already mounted. */
  instructions?: string | null;
}) {
  const navigate = useNavigate();
  const [meetings, setMeetings] = useState<Meeting[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function refresh() {
    try {
      setMeetings(await api.listMeetings(chapterId));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("meetings.couldNotLoad"));
    }
  }

  usePageLoading(!meetings && !error);
  useEffect(() => {
    refresh();
  }, [chapterId]);

  async function handleRsvp(meeting: Meeting) {
    try {
      if (hasRsvpOrPlace(meeting)) {
        await api.cancelRsvp(chapterId, meeting.date);
      } else {
        const firstEver = await isFirstEverRsvp();
        await api.rsvp(chapterId, meeting.date);
        if (firstEver) {
          // First RSVP ever -> back to Home's "Get Started" checklist, which
          // now shows step 3 done (same pattern as ChapterChat.tsx's
          // first-group join).
          navigate("/");
          return;
        }
      }
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("meeting.couldNotUpdateRsvp"));
    }
  }

  async function handleDecline(meeting: Meeting) {
    try {
      await api.declineRsvp(chapterId, meeting.date);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("meeting.couldNotUpdateRsvp"));
    }
  }

  return (
    <div className="admin-panel">
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
        <h3>{t("nav.upcomingMeetings")}</h3>
        <Link to="/guide" className="text-btn">
          {t("meetings.newHere")}
        </Link>
      </div>
      {error && <p className="error">{error}</p>}
      <UpcomingMeetingsList
        meetings={meetings}
        chapterId={chapterId}
        canModerate={canModerate}
        onRsvp={handleRsvp}
        onDecline={handleDecline}
        onCancelled={refresh}
        instructions={instructions}
      />

      {/* Scheduling lives on its own page (NewMeeting.tsx) with this
          group preselected - a series or a one-off. */}
      {canModerate && (
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginTop: 12 }}>
          <Link className="btn" to={`/meetings/new?chapter=${chapterId}`}>
            {t("newMeeting.button")}
          </Link>
          <Link className="btn outline" to={`/chapters/${chapterId}/rsvp-report`}>
            {t("rsvpQueue.reliabilityReport")}
          </Link>
        </div>
      )}
    </div>
  );
}
