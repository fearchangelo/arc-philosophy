import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { api } from "../lib/api";
import { decodeClaims, getIdToken, isAdmin as isAdminClaim, isGoogleAccount } from "../lib/auth";
import { flagForCountryName } from "../lib/countryCodes";
import { MeetingLinkRow } from "../components/MeetingLinkRow";
import { PendingReportModal } from "../components/PendingReportModal";
import { PendingReviewModal } from "../components/PendingReviewModal";
import { formatMeetingDate, formatTime12h } from "../lib/formatMeeting";
import type { Chapter, Meeting, PendingReport, PendingReview } from "../lib/types";
import { t, tn } from "../i18n";
import { usePageLoading } from "../lib/pageReady";

const MEETINGS_PREVIEW_COUNT = 3;

function firstName(displayName: string): string {
  return displayName.trim().split(/\s+/)[0] || displayName;
}

type UpcomingMeeting = Meeting & { chapterName: string; country: string };

// Per-device only (no account-level signal for "did they actually read
// it") - good enough for a checklist item whose only purpose is a gentle
// nudge, not a real gate like the other three steps. Keyed by user (sub)
// so a second account signing in on the same browser doesn't inherit
// the first one's checkmark.
function guideReadKey(sub: string): string {
  return `philosophy.guide_read.${sub}`;
}

function markGuideRead(sub: string): void {
  try {
    localStorage.setItem(guideReadKey(sub), "1");
  } catch {
    // Private browsing / storage disabled - step 4 just won't show as
    // done on a later visit, not worth surfacing an error for.
  }
}

function hasReadGuide(sub: string): boolean {
  try {
    return localStorage.getItem(guideReadKey(sub)) === "1";
  } catch {
    return false;
  }
}

function StepText({ done, children }: { done: boolean; children: ReactNode }) {
  return done ? (
    <span style={{ textDecoration: "line-through", color: "var(--muted)" }}>{children} ✅</span>
  ) : (
    <>{children}</>
  );
}

// The landing screen after login - a personal dashboard of "your stuff"
// (the chapters you've joined and their next meetings), distinct from
// ChapterDirectory.tsx (browsing/discovering chapters across the whole
// network). For a Member who hasn't graduated onboarding yet (see
// `graduated` below), this instead leads with a 4-step "Get Started"
// checklist - the dashboard sections underneath still render, but stay
// in their own already-handled empty states until then. Once all four
// steps are done the checklist shows completed exactly once: that view
// records it (POST /me/onboarding-complete), and from the next load on
// it's gone.
export function Home() {
  const token = getIdToken();
  const claims = token ? decodeClaims(token) : null;
  const admin = claims ? isAdminClaim(claims) : false;
  const sub = claims?.sub ?? "";
  const [greetingName, setGreetingName] = useState<string | null>(null);
  const [hasCustomName, setHasCustomName] = useState(false);
  const [guideRead, setGuideRead] = useState(false);
  const [chapters, setChapters] = useState<Chapter[] | null>(null);
  const [meetings, setMeetings] = useState<UpcomingMeeting[] | null>(null);
  const [meetingsExpanded, setMeetingsExpanded] = useState(false);
  const [pendingReports, setPendingReports] = useState<PendingReport[]>([]);
  const [openReport, setOpenReport] = useState<PendingReport | null>(null);
  const [pendingReviews, setPendingReviews] = useState<PendingReview[]>([]);
  const [openReview, setOpenReview] = useState<PendingReview | null>(null);
  // null while still loading - distinguishes "don't know yet" from "no",
  // so the checklist doesn't flash step 3 as incomplete for a moment.
  const [graduated, setGraduated] = useState<boolean | null>(null);
  // As of this page load, from the profile - null while it loads. Not
  // flipped when this view records completion below, so the finished
  // checklist stays up for the rest of this visit.
  const [onboardingDoneAtLoad, setOnboardingDoneAtLoad] = useState<boolean | null>(null);
  const markedComplete = useRef(false);
  const [error, setError] = useState<string | null>(null);

  usePageLoading((!meetings || !chapters || onboardingDoneAtLoad === null) && !error);
  useEffect(() => {
    setGuideRead(sub ? hasReadGuide(sub) : false);
  }, [sub]);

  useEffect(() => {
    api
      .getMyProfile()
      .then((p) => {
        setGreetingName(firstName(p.displayName));
        setHasCustomName(p.hasCustomDisplayName);
        setOnboardingDoneAtLoad(p.onboardingDone);
      })
      // Can't tell - fall back to the old behavior (graduated alone
      // decides) rather than hiding the checklist from a new member.
      .catch(() => setOnboardingDoneAtLoad(false));
  }, []);

  // Empty for anyone who isn't a Leader (the endpoint only looks at led
  // chapters), so the section below simply never renders for them.
  // Failures are swallowed the same way - it's a reminder, not core
  // dashboard content worth an error banner.
  function loadPendingReports() {
    api
      .getPendingReports()
      .then(setPendingReports)
      .catch(() => {});
  }

  useEffect(loadPendingReports, []);

  // Same reminder treatment for the member side: recent meetings they
  // RSVP'd to and haven't rated (or dismissed) yet.
  useEffect(() => {
    api
      .getPendingReviews()
      .then(setPendingReviews)
      .catch(() => {});
  }, []);

  function dropPendingReview(r: PendingReview) {
    setPendingReviews((list) =>
      list.filter((x) => x.chapterId !== r.chapterId || x.date !== r.date),
    );
  }

  async function handleDismissReview(r: PendingReview) {
    dropPendingReview(r);
    // Optimistic - if it didn't stick, the nudge just comes back on the
    // next visit.
    await api.dismissReview(r.chapterId, r.date).catch(() => {});
  }

  useEffect(() => {
    api
      .getMyMemberships()
      .then(async (chapterIds) => {
        const [chapterResults, meetingResults] = await Promise.all([
          Promise.all(chapterIds.map((id) => api.getChapter(id))),
          Promise.all(chapterIds.map((id) => api.listMeetings(id))),
        ]);

        setChapters(chapterResults);

        const chapterById = new Map(chapterResults.map((c) => [c.id, c]));
        const merged = meetingResults
          .flat()
          // "Your upcoming meetings" means what it says - every scheduled
          // meeting in a joined group, RSVP'd or not, isn't "yours" yet.
          // Matches Profile.tsx's "Upcoming Meetings You're Attending",
          // which already filters this same way.
          .filter((m) => m.rsvped)
          .map((m) => ({
            ...m,
            chapterName: chapterById.get(m.chapterId)?.name ?? "",
            country: chapterById.get(m.chapterId)?.country ?? "",
          }))
          .sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time));
        setMeetings(merged);

        if (chapterIds.length === 0) {
          setGraduated(false);
          return;
        }
        // "Graduated" out of onboarding once the meeting they RSVP'd to as
        // part of it has actually happened - checked via past-meeting
        // history (PastMeeting.rsvped) rather than a stored flag, so it's
        // always consistent with what actually happened and never needs
        // its own reset/migration.
        const pastResults = await Promise.all(chapterIds.map((id) => api.listPastMeetings(id)));
        setGraduated(pastResults.flat().some((m) => m.rsvped));
      })
      .catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)));
  }, []);

  const visibleMeetings = meetingsExpanded ? meetings : meetings?.slice(0, MEETINGS_PREVIEW_COUNT);

  // A Google account arrives with its name and photo already set, so
  // there's nothing to set up - done from its very first sign-in, Save or
  // not. Email/phone accounts are done once they've saved a name.
  const step1Done = hasCustomName || (claims ? isGoogleAccount(claims) : false);
  const step2Done = Boolean(chapters && chapters.length > 0);
  const step3Done = Boolean(meetings?.some((m) => m.rsvped));
  const step4Done = guideRead;
  const allStepsDone = step1Done && step2Done && step3Done && step4Done;
  const showOnboarding = !admin && graduated === false && onboardingDoneAtLoad === false;

  useEffect(() => {
    if (!showOnboarding || !allStepsDone || markedComplete.current) return;
    markedComplete.current = true;
    api.markOnboardingComplete().catch(() => {
      // Not recorded - they'll just see the completed checklist once more.
      markedComplete.current = false;
    });
  }, [showOnboarding, allStepsDone]);

  return (
    <div className="page">
      <h2>{greetingName ? t("home.helloName", { name: greetingName }) : t("home.hello")}</h2>
      {error && <p className="error">{error}</p>}

      {showOnboarding && (
        <div className="admin-panel">
          <h3 style={{ marginTop: 0 }}>{t("home.getStarted")}</h3>
          <ol
            style={{
              margin: 0,
              paddingLeft: 20,
              display: "flex",
              flexDirection: "column",
              gap: 10,
            }}
          >
            <li>
              <StepText done={step1Done}>
                {t("home.step1")}
                {!step1Done && (
                  <>
                    {" "}
                    <Link to="/profile?onboarding=1">{t("home.step1Link")}</Link>
                  </>
                )}
              </StepText>
            </li>
            <li>
              <StepText done={step2Done}>
                {t("home.step2")}
                {!step2Done && (
                  <>
                    {" "}
                    <Link to="/chapters">{t("home.step2Link")}</Link>
                  </>
                )}
              </StepText>
            </li>
            <li>
              {!step2Done && t("home.step3Locked")}
              {step2Done && (
                <StepText done={step3Done}>
                  {t("home.step3")}
                  {!step3Done && chapters && (
                    <>
                      {" "}
                      <Link to={`/chapters/${chapters[0].id}/welcome`}>{t("home.step3Link")}</Link>
                    </>
                  )}
                </StepText>
              )}
            </li>
            <li>
              <StepText done={step4Done}>
                {t("home.step4")}
                {!step4Done && (
                  <>
                    {" "}
                    <Link to="/guide" onClick={() => sub && markGuideRead(sub)}>
                      {t("home.step4Link")}
                    </Link>
                  </>
                )}
              </StepText>
            </li>
          </ol>
          {allStepsDone && <p style={{ margin: "14px 0 0" }}>{t("home.allSet")}</p>}
        </div>
      )}

      {pendingReports.length > 0 && (
        <div className="admin-panel">
          <h3>{t("home.pendingReports")}</h3>
          <p className="hint" style={{ marginTop: -4 }}>
            {t("home.pendingReportsHint")}
          </p>
          <ul className="chapter-list">
            {pendingReports.map((r) => {
              const flag = flagForCountryName(r.country);
              return (
                <li key={`${r.chapterId}:${r.date}`} className="link-row">
                  <button type="button" className="row-link" onClick={() => setOpenReport(r)}>
                    {flag ? `${flag} ` : ""}
                    {r.chapterName}
                  </button>
                  <span className="distance">
                    {formatMeetingDate(r.date)} &middot; {formatTime12h(r.time)} &middot;{" "}
                    {tn("meeting.rsvps", r.rsvpCount)}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {pendingReviews.length > 0 && (
        <div className="admin-panel">
          <h3>{t("home.pendingReviews")}</h3>
          <p className="hint" style={{ marginTop: -4 }}>
            {t("home.pendingReviewsHint")}
          </p>
          <ul className="chapter-list">
            {pendingReviews.map((r) => {
              const flag = flagForCountryName(r.country);
              return (
                <li key={`${r.chapterId}:${r.date}`} style={{ flexWrap: "wrap" }}>
                  <span style={{ flex: 1, minWidth: 0 }}>
                    <strong>
                      {flag ? `${flag} ` : ""}
                      {r.chapterName}
                    </strong>
                    <span className="distance" style={{ display: "block", marginTop: 2 }}>
                      {formatMeetingDate(r.date)} &middot; {formatTime12h(r.time)}
                    </span>
                  </span>
                  <span
                    style={{
                      display: "flex",
                      flexDirection: "column",
                      alignItems: "center",
                      gap: 6,
                    }}
                  >
                    <button type="button" className="btn" onClick={() => setOpenReview(r)}>
                      {t("home.review")}
                    </button>
                    <button
                      type="button"
                      className="link-btn"
                      style={{ marginTop: 0 }}
                      onClick={() => handleDismissReview(r)}
                    >
                      {t("home.dismiss")}
                    </button>
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {openReport && (
        <PendingReportModal
          report={openReport}
          onClose={() => setOpenReport(null)}
          onSaved={loadPendingReports}
        />
      )}
      {openReview && (
        <PendingReviewModal
          review={openReview}
          onClose={() => setOpenReview(null)}
          onSubmitted={() => dropPendingReview(openReview)}
        />
      )}

      <div className="admin-panel">
        <h3>{t("home.yourUpcomingMeetings")}</h3>
        {!meetings && !error && <p className="loading">{t("common.loading")}</p>}
        {meetings && meetings.length === 0 && showOnboarding && (
          <p className="muted">{t("home.noMeetingSeeGetStarted")}</p>
        )}
        {meetings && meetings.length === 0 && !showOnboarding && (
          <p className="muted">{t("home.noUpcomingMeetings")}</p>
        )}
        {meetings && meetings.length > 0 && (
          <ul className="chapter-list">
            {visibleMeetings!.map((m) => (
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
            {meetings.length > MEETINGS_PREVIEW_COUNT && (
              <li className="stack-row">
                <button className="text-btn" onClick={() => setMeetingsExpanded((v) => !v)}>
                  {meetingsExpanded
                    ? t("common.showFewer")
                    : t("common.nMore", { count: meetings.length - MEETINGS_PREVIEW_COUNT })}
                </button>
              </li>
            )}
          </ul>
        )}
        {chapters && chapters.length > 0 && (
          <Link
            className="link-btn"
            to="/meetings/nearby"
            style={{ display: "inline-block", marginTop: 12 }}
          >
            {t("home.findMoreMeetings")}
          </Link>
        )}
      </div>

      <div className="admin-panel">
        <h3>{t("home.yourGroups")}</h3>
        {!chapters && !error && <p className="loading">{t("common.loading")}</p>}
        {chapters && chapters.length === 0 && admin && (
          <>
            <p className="muted">{t("home.noGroupYet")}</p>
            <Link className="btn" to="/chapters">
              {t("groups.findNearYou")}
            </Link>
          </>
        )}
        {chapters && chapters.length === 0 && !admin && (
          <p className="muted">{t("home.noGroupSeeGetStarted")}</p>
        )}
        {chapters && chapters.length > 0 && (
          <>
            <ul className="chapter-list">
              {chapters.map((chapter) => {
                const flag = flagForCountryName(chapter.country);
                return (
                  <li key={chapter.id} className="link-row">
                    <Link to={`/chapters/${chapter.id}`}>
                      {flag ? `${flag} ` : ""}
                      {chapter.name}
                    </Link>
                    <span className="distance">{chapter.city}</span>
                  </li>
                );
              })}
            </ul>
            <Link
              className="link-btn"
              to="/chapters"
              style={{ display: "inline-block", marginTop: 12 }}
            >
              {t("home.viewMoreGroups")}
            </Link>
          </>
        )}
      </div>

      {/* The Guide's only way in for a plain Member, whose BottomNav.tsx
          has no Guide tab. */}
      <Link className="btn outline" to="/guide" onClick={() => sub && markGuideRead(sub)}>
        {t("home.viewMeetupGuide")}
      </Link>
    </div>
  );
}
