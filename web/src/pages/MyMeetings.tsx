import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../lib/api";
import { decodeClaims, getIdToken, isAdmin as isAdminClaim } from "../lib/auth";
import { MeetingLinkRow } from "../components/MeetingLinkRow";
import type { PastMeeting } from "../lib/types";
import { locale, t } from "../i18n";
import { usePageLoading } from "../lib/pageReady";

type UpcomingRow = {
  chapterId: string;
  chapterName: string;
  country: string;
  date: string;
  time: string;
  rsvpCount: number;
};
type PastRow = PastMeeting & { chapterName: string };

// TopNav's "My Meetings" (regular members - Admins get the network-wide
// /admin/meetings and /admin/meetings/past instead) - a member's own
// upcoming and past meetings, aggregated across every group they've
// joined. Nothing here is a new backend concept: same per-chapter
// listMeetings/listPastMeetings calls Home.tsx and PastMeetingsPanel.tsx
// already make, just fetched for every joined chapter and merged instead
// of one.
function formatPastDate(date: string): string {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString(locale(), {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

export function MyMeetings() {
  const [upcoming, setUpcoming] = useState<UpcomingRow[] | null>(null);
  const [past, setPast] = useState<PastRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Facilitators and Admins get "Create meeting" here too - this is the
  // bottom nav's Meetings tab on a phone, for Admins as well.
  const token = getIdToken();
  const admin = token ? isAdminClaim(decodeClaims(token)) : false;
  const [canSchedule, setCanSchedule] = useState(admin);

  usePageLoading((!upcoming || !past) && !error);
  useEffect(() => {
    if (admin) return;
    api
      .getMyLeaderships()
      .then((ids) => setCanSchedule(ids.length > 0))
      .catch(() => {});
  }, [admin]);

  useEffect(() => {
    api
      .getMyMemberships()
      .then(async (chapterIds) => {
        if (chapterIds.length === 0) {
          setUpcoming([]);
          setPast([]);
          return;
        }

        const chapters = await Promise.all(chapterIds.map((id) => api.getChapter(id)));
        const chapterNameById = new Map(chapters.map((c) => [c.id, c.name]));
        const countryById = new Map(chapters.map((c) => [c.id, c.country]));

        const [upcomingResults, pastResults] = await Promise.all([
          Promise.all(chapterIds.map((id) => api.listMeetings(id))),
          Promise.all(chapterIds.map((id) => api.listPastMeetings(id))),
        ]);

        setUpcoming(
          upcomingResults
            .flat()
            .filter((m) => m.rsvped)
            .map((m) => ({
              chapterId: m.chapterId,
              chapterName: chapterNameById.get(m.chapterId) ?? "",
              country: countryById.get(m.chapterId) ?? "",
              date: m.date,
              time: m.time,
              rsvpCount: m.rsvpCount,
            }))
            .sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time)),
        );

        setPast(
          pastResults
            .flat()
            .filter((m) => m.rsvped)
            .map((m) => ({ ...m, chapterName: chapterNameById.get(m.chapterId) ?? "" }))
            .sort((a, b) => b.date.localeCompare(a.date)),
        );
      })
      .catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)));
  }, []);

  return (
    <div className="page">
      <div className="page-header">
        <h2>{t("nav.myMeetings")}</h2>
        {canSchedule && (
          <Link className="btn" to="/meetings/new">
            {t("newMeeting.button")}
          </Link>
        )}
      </div>
      {error && <p className="error">{error}</p>}

      <div className="admin-panel">
        <h3>{t("nav.upcomingMeetings")}</h3>
        {!upcoming && !error && <p className="loading">{t("common.loading")}</p>}
        {upcoming && upcoming.length === 0 && <p className="muted">{t("myMeetings.noUpcoming")}</p>}
        {upcoming && upcoming.length > 0 && (
          <ul className="chapter-list">
            {upcoming.map((m) => (
              <MeetingLinkRow
                key={`${m.chapterId}:${m.date}`}
                chapterId={m.chapterId}
                chapterName={m.chapterName}
                country={m.country}
                date={m.date}
                time={m.time}
                rsvpCount={m.rsvpCount}
              />
            ))}
          </ul>
        )}
      </div>

      <div className="admin-panel">
        <h3>{t("nav.pastMeetings")}</h3>
        {!past && !error && <p className="loading">{t("common.loading")}</p>}
        {past && past.length === 0 && <p className="muted">{t("pastMeetings.none")}</p>}
        {past && past.length > 0 && (
          <ul className="chapter-list">
            {past.map((m) => (
              <li key={`${m.chapterId}:${m.date}`} className="link-row">
                <Link to={`/chapters/${m.chapterId}/meetings/${m.date}`}>
                  {m.chapterName} &middot; {formatPastDate(m.date)}
                </Link>
                <span className="distance">
                  {m.attendanceCount !== null
                    ? t("meeting.attended", { count: m.attendanceCount })
                    : t("meeting.attendanceNotReported")}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
