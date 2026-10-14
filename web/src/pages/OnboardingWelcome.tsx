import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api } from "../lib/api";
import { UpcomingMeetingsList } from "../components/UpcomingMeetingsList";
import { isFirstEverRsvp } from "../lib/firstRsvp";
import type { Chapter, Meeting } from "../lib/types";
import { t } from "../i18n";
import { usePageLoading } from "../lib/pageReady";

// Step 3 of Home.tsx's "Get Started" checklist ("Join a meeting") - shows
// the group's upcoming meetings and lets a brand-new member RSVP to one,
// using the same pill-date-selector + detail-card layout as the full
// group page (MeetingsPanel.tsx) and the signed-out preview (ChapterChat.tsx),
// via UpcomingMeetingsList - previously this had its own, simpler card-per-
// date layout. Home.tsx's step 3 then shows done and a "you're all set"
// message takes over once this member RSVPs, until that meeting actually
// happens (Home.tsx's `graduated`).
export function OnboardingWelcome() {
  const { chapterId } = useParams<{ chapterId: string }>();
  const navigate = useNavigate();
  const [chapter, setChapter] = useState<Chapter | null>(null);
  const [meetings, setMeetings] = useState<Meeting[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  usePageLoading((!chapter || !meetings) && !error);
  useEffect(() => {
    if (!chapterId) return;
    api
      .getChapter(chapterId)
      .then(setChapter)
      .catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)));
    api
      .listMeetings(chapterId)
      .then(setMeetings)
      .catch(() => setMeetings([]));
  }, [chapterId]);

  async function refresh() {
    if (!chapterId) return;
    try {
      setMeetings(await api.listMeetings(chapterId));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("meetings.couldNotLoad"));
    }
  }

  async function handleRsvp(meeting: Meeting) {
    if (!chapterId) return;
    setError(null);
    try {
      if (meeting.rsvped) {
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
      <h2>{t("onboarding.youreIn")}</h2>
      <p className="hint" style={{ marginTop: -8 }}>
        {t("onboarding.welcomeTo", { name: chapter.name })}
      </p>

      <div className="admin-panel">
        <h3 style={{ marginTop: 0 }}>{t("nav.upcomingMeetings")}</h3>
        <UpcomingMeetingsList
          meetings={meetings}
          chapterId={chapterId!}
          canModerate={false}
          onRsvp={handleRsvp}
          emptyMessage={t("onboarding.noMeetings")}
        />
        {error && <p className="error">{error}</p>}
      </div>

      <div className="admin-panel">
        <h3 style={{ marginTop: 0 }}>{t("onboarding.notSure")}</h3>
        <p style={{ margin: "0 0 12px" }}>{t("onboarding.guideIntro")}</p>
        <Link className="btn outline" to="/guide">
          {t("onboarding.readGuide")}
        </Link>
      </div>

      <Link className="btn" to={`/chapters/${chapterId}`}>
        {t("onboarding.continueTo", { name: chapter.name })}
      </Link>
    </div>
  );
}
