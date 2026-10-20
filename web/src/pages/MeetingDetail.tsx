import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api } from "../lib/api";
import {
  decodeClaims,
  getIdToken,
  isAdmin as isAdminClaim,
  setPostLoginChapter,
  SIGN_IN_PATH,
} from "../lib/auth";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { GoogleMapsLink } from "../components/GoogleMapsLink";
import { MeetingReportForm } from "../components/MeetingReportForm";
import { MeetingReviewSection } from "../components/MeetingReviewSection";
import { StarRating } from "../components/StarRating";
import { isFirstEverRsvp } from "../lib/firstRsvp";
import { formatTime12h } from "../lib/formatMeeting";
import { renderMarkdown } from "../lib/renderMarkdown";
import { localizedPath, shareLink } from "../lib/share";
import { publicUrl } from "../lib/platform";
import { addToCalendar } from "../lib/native";
import { useFeatureFlags } from "../lib/useFeatureFlags";
import { hasMeetingStarted } from "../lib/timezone";
import type {
  Chapter,
  Facilitator,
  Meeting,
  Membership,
  MeetingWithReviews,
  RsvpEntry,
} from "../lib/types";
import { initials } from "../lib/initials";
import { LineIcon as Icon } from "../components/LineIcon";
import { RsvpButton, hasRsvpOrPlace } from "../components/RsvpButton";
import { flagForCountryName } from "../lib/countryCodes";
import { locale, t, tn, Trans } from "../i18n";
import { usePageLoading } from "../lib/pageReady";

function formatPillDate(date: string): string {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString(locale(), {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

function Avatar({ name, src }: { name: string; src?: string | null }) {
  return src ? (
    <img className="md-avatar" src={src} alt="" title={name} />
  ) : (
    <span className="md-avatar" title={name} aria-hidden="true">
      {initials(name || "?")}
    </span>
  );
}

function formatFullDate(date: string): string {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString(locale(), {
    weekday: "long",
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

// A single meeting's own page - date/time/location/topic in full (the
// detail MeetingsPanel.tsx's card used to hide behind a "Show topic &
// details" toggle, now removed there in favor of linking here), a
// Join/Leave RSVP action while the meeting is upcoming, and the
// rate-and-review flow once it's past. Reachable from any meeting link
// (Home.tsx's upcoming-meetings list, etc.) - `date` is the YYYY-MM-DD
// route param, matching how meetings/repo.ts keys them.
export function MeetingDetail() {
  const { chapterId, date } = useParams<{ chapterId: string; date: string }>();
  const navigate = useNavigate();
  const flags = useFeatureFlags();
  const [chapter, setChapter] = useState<Chapter | null>(null);
  const [membership, setMembership] = useState<Membership | null>(null);
  const [meeting, setMeeting] = useState<MeetingWithReviews | null>(null);
  const [shareStatus, setShareStatus] = useState<"idle" | "copied">("idle");
  const [rsvpBusy, setRsvpBusy] = useState(false);
  const [confirmingCancel, setConfirmingCancel] = useState(false);
  const [canceling, setCanceling] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [upcoming, setUpcoming] = useState<Meeting[]>([]);
  const [facilitators, setFacilitators] = useState<Facilitator[] | null>(null);
  const [rsvps, setRsvps] = useState<RsvpEntry[] | null>(null);
  const topicRef = useRef<HTMLElement>(null);
  const [topicFlash, setTopicFlash] = useState(false);

  const token = getIdToken();
  const claims = token ? decodeClaims(token) : null;
  const userId = claims?.sub ?? "";
  const admin = claims ? isAdminClaim(claims) : false;
  const canModerate = admin || membership?.role === "leader";

  async function refresh() {
    if (!chapterId || !date) return;
    try {
      setMeeting(await api.getMeeting(chapterId, date));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("meeting.couldNotLoad"));
    }
  }

  usePageLoading(!meeting && !error);
  useEffect(() => {
    if (!chapterId) return;
    api
      .getChapter(chapterId)
      .then(setChapter)
      .catch(() => {});
    // A signed-out visitor (public browsing/shared meeting link) has no
    // membership to check - GET .../membership stays authenticated-only,
    // so calling it here would just 401.
    if (token) {
      api
        .getMyMembership(chapterId)
        .then(setMembership)
        .catch(() => setMembership(null));
    }
  }, [chapterId, token]);

  useEffect(() => {
    refresh();
  }, [chapterId, date]);

  // The top Topic row (and a shared ".../meetings/<date>#topic" link) -
  // scrolls to the full graphic and questions, with a brief highlight so
  // the eye lands there. No animation for reduce-motion users.
  function scrollToTopic(smooth: boolean) {
    const el = topicRef.current;
    if (!el) return;
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    el.scrollIntoView({ behavior: smooth && !reduce ? "smooth" : "auto", block: "start" });
    if (window.location.hash !== "#topic") {
      window.history.replaceState(window.history.state, "", "#topic");
    }
    setTopicFlash(true);
    window.setTimeout(() => setTopicFlash(false), 1600);
  }

  const meetingLoaded = Boolean(meeting);
  useEffect(() => {
    if (meetingLoaded && window.location.hash === "#topic") scrollToTopic(false);
  }, [meetingLoaded]);

  // The date pills (the group's other upcoming meetings) and who's
  // hosting - Facilitators are a signed-in-only list (API's GET
  // .../facilitators), so a signed-out visitor just doesn't get that row.
  useEffect(() => {
    if (!chapterId) return;
    api
      .listMeetings(chapterId)
      .then(setUpcoming)
      .catch(() => setUpcoming([]));
    if (token) {
      api
        .listFacilitators(chapterId)
        .then(setFacilitators)
        .catch(() => setFacilitators(null));
    }
  }, [chapterId, token]);

  // Who's going, by name - Facilitator/Admin-only (same tier as the RSVP
  // list on the group page); everyone else sees the count.
  useEffect(() => {
    if (!chapterId || !date || !canModerate) return;
    api
      .listRsvps(chapterId, date)
      .then(setRsvps)
      .catch(() => setRsvps(null));
  }, [chapterId, date, canModerate, meeting?.rsvpCount]);

  async function handleDecline() {
    if (!chapterId || !date) return;
    setRsvpBusy(true);
    setError(null);
    try {
      await api.declineRsvp(chapterId, date);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("meeting.couldNotUpdateRsvp"));
    } finally {
      setRsvpBusy(false);
    }
  }

  async function handleToggleRsvp() {
    if (!chapterId || !date || !meeting) return;
    setRsvpBusy(true);
    setError(null);
    try {
      if (hasRsvpOrPlace(meeting)) {
        await api.cancelRsvp(chapterId, date);
      } else {
        const firstEver = await isFirstEverRsvp();
        await api.rsvp(chapterId, date);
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
    } finally {
      setRsvpBusy(false);
    }
  }

  // The phone's own calendar in the app, an .ics file in a browser.
  async function handleAddToCalendar() {
    if (!chapterId || !date || !meeting || !chapter) return;
    try {
      await addToCalendar({
        title: t("meeting.calendarTitle", { name: chapter.name }),
        date: meeting.date,
        time: meeting.time,
        timeZone: chapter.timezone,
        location: meeting.address,
        url: publicUrl(localizedPath(`/chapters/${chapterId}/meetings/${date}`)),
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : t("meeting.couldNotAddToCalendar"));
    }
  }

  async function handleShare() {
    if (!chapterId || !date) return;
    const result = await shareLink(
      chapter ? t("meeting.shareTitle", { name: chapter.name }) : t("meeting.meetup"),
      publicUrl(localizedPath(`/chapters/${chapterId}/meetings/${date}`)),
    );
    if (result === "copied") {
      setShareStatus("copied");
      setTimeout(() => setShareStatus("idle"), 2000);
    }
  }

  function handleSignUpToJoin() {
    if (chapterId) setPostLoginChapter(chapterId);
    navigate(SIGN_IN_PATH);
  }

  async function handleCancel() {
    if (!chapterId || !date) return;
    setCanceling(true);
    setError(null);
    try {
      await api.cancelMeeting(chapterId, date);
      setConfirmingCancel(false);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("meeting.couldNotCancel"));
    } finally {
      setCanceling(false);
    }
  }

  async function handleRate(rating: number, comment: string) {
    if (!chapterId || !date) return;
    const review = await api.submitReview(chapterId, date, rating, comment);
    setMeeting((prev) =>
      prev
        ? { ...prev, reviews: [...prev.reviews.filter((r) => r.userId !== userId), review] }
        : prev,
    );
  }

  if (!meeting) {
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

  // "Past" means this meeting's actual start (date+time, in the group's
  // own timezone) has already passed - not just that its calendar date
  // has, which can be off by up to ~14 hours depending where the group
  // is. Falls back to UTC for the brief moment before the chapter fetch
  // resolves (or if it fails) - same fallback the backend uses.
  const isPast = hasMeetingStarted(meeting.date, meeting.time, chapter?.timezone ?? "UTC");
  const topicName = meeting.materialized ? meeting.topic : null;
  // Its own topic's catalog details come with the meeting (topicDetail,
  // matched server-side - plain Members can't load the catalog itself); no
  // topic of its own falls back to the chapter's weekly topic for that
  // week (meeting.effectiveTopic) instead of "TBD".
  const topic = topicName
    ? {
        imageUrl: meeting.topicDetail?.imageUrl ?? null,
        jumpOffQuestions: meeting.topicDetail?.jumpOffQuestions ?? null,
      }
    : meeting.effectiveTopic;
  const displayTopicName = topicName ?? meeting.effectiveTopic?.text ?? null;

  // The meeting's own picture if a Facilitator set one (EditMeeting.tsx),
  // else the group photo - the members' picture - else the logo, else the
  // topic's (shown again in its own section below regardless, so it's the
  // least-preferred hero rather than not a candidate at all). Same order
  // as og-snapshot.ts's meetingOgPage, so a shared link's preview matches
  // this page once you tap through.
  const heroImage =
    meeting.imageUrl ?? chapter?.groupPhotoUrl ?? chapter?.logoUrl ?? topic?.imageUrl ?? null;
  const topicImage = topic?.imageUrl ?? null;
  // Anything below worth jumping to - otherwise the top row is just a label.
  const topicHasMore = Boolean((topicImage && topicImage !== heroImage) || topic?.jumpOffQuestions);
  // The graphic as the row's thumbnail - unless it's already the big
  // header picture, in which case a plain book icon avoids showing it twice.
  const topicThumb =
    topicImage && topicImage !== heroImage ? (
      <span className="md-row-icon thumb">
        <img src={topicImage} alt="" />
      </span>
    ) : (
      <span className="md-row-icon">
        <Icon name="book" />
      </span>
    );
  const canceled = meeting.status === "canceled";
  const instructions = [chapter?.meetingInstructions, meeting.instructions].filter(Boolean);
  const mapsUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(meeting.address)}`;

  const groupCard = chapter && (
    <Link className="md-group-card" to={`/chapters/${chapterId}`}>
      {chapter.logoUrl || chapter.groupPhotoUrl ? (
        <img src={chapter.logoUrl ?? chapter.groupPhotoUrl!} alt="" />
      ) : (
        <span className="md-group-card-placeholder" aria-hidden="true">
          {initials(chapter.name)}
        </span>
      )}
      <div>
        <strong>
          {flagForCountryName(chapter.country)} {chapter.name}
        </strong>
        <span>{tn("groups.members", chapter.memberCount)}</span>
      </div>
    </Link>
  );

  const people = (
    <div className="md-people">
      {facilitators && (
        <div>
          <h3>
            {t("group.facilitators")} <span className="md-count">{facilitators.length}</span>
          </h3>
          <div className="md-avatars">
            {facilitators.map((f) => (
              <Avatar key={f.userId} name={f.userName} src={f.profilePictureUrl} />
            ))}
          </div>
          {facilitators.length > 0 && (
            <p className="muted">{facilitators.map((f) => f.userName).join(", ")}</p>
          )}
        </div>
      )}
      <div>
        <h3>
          {t("adminMeetings.rsvps")} <span className="md-count">{meeting.rsvpCount}</span>
        </h3>
        {/* Names are Facilitator/Admin-only - everyone else gets the
            count in the heading above. */}
        {rsvps && rsvps.length > 0 && (
          <div className="md-avatars">
            {rsvps.slice(0, 4).map((r) => (
              <Avatar key={r.userId} name={r.userName} />
            ))}
            {rsvps.length > 4 && <span className="md-avatar more">+{rsvps.length - 4}</span>}
          </div>
        )}
      </div>
    </div>
  );

  // A past meeting gets a pared-down page: the photo from that meeting if
  // a Facilitator uploaded one (else the group photo), the group, date,
  // topic, who facilitated/RSVP'd, how many came, and the reviews. No map,
  // description, share or RSVP controls - all that's left to do is report
  // it (Facilitators) and review it (members who RSVP'd).
  if (isPast && !canceled) {
    const pastPhoto = (meeting.materialized ? meeting.photoUrl : null) ?? chapter?.groupPhotoUrl;
    const attendance = meeting.materialized ? meeting.attendanceCount : null;
    const avgRating =
      meeting.reviews.length > 0
        ? meeting.reviews.reduce((sum, r) => sum + r.rating, 0) / meeting.reviews.length
        : null;
    return (
      <div className="page md-page">
        {token && (
          <Link
            className="link-btn"
            style={{ display: "inline-block", marginBottom: 12 }}
            to="/meetings/mine"
          >
            {t("nav.backToMeetings")}
          </Link>
        )}
        {pastPhoto && (
          <div className="md-hero">
            <img src={pastPhoto} alt={t("meeting.groupPhotoAlt")} />
          </div>
        )}

        {groupCard}

        <div className="md-rows">
          <div className="md-row">
            <span className="md-row-icon">
              <Icon name="calendar" />
            </span>
            <div className="md-row-text">
              <strong>{formatFullDate(meeting.date)}</strong>
              <span>{formatTime12h(meeting.time)}</span>
            </div>
          </div>
        </div>

        <section className="md-section md-topic-section">
          <h3>
            {t("meeting.topic")}: {displayTopicName ?? t("meeting.tbd")}
          </h3>
          {topicImage && <img className="md-topic-image" src={topicImage} alt="" />}
        </section>

        {people}

        <section className="md-section">
          <p className="md-attendance">
            {attendance === null ? (
              t("meeting.attendanceNotReported")
            ) : (
              <Trans
                k={
                  new Intl.PluralRules(locale()).select(attendance) === "one"
                    ? "meeting.peopleAttended_one"
                    : "meeting.peopleAttended_other"
                }
                values={{ count: <strong>{attendance}</strong> }}
              />
            )}
          </p>
          {avgRating !== null && (
            <p className="md-rating">
              <StarRating value={Math.round(avgRating)} readOnly />
              <span>
                {avgRating.toFixed(1)} &middot; {tn("meeting.reviews", meeting.reviews.length)}
              </span>
            </p>
          )}
        </section>

        {canModerate && (
          <div className="admin-panel">
            <h3>{t("meeting.attendanceAndPhoto")}</h3>
            <MeetingReportForm
              key={`${meeting.materialized}-${meeting.materialized ? meeting.attendanceCount : ""}`}
              meeting={meeting}
              onSaved={refresh}
            />
          </div>
        )}

        <section className="md-section">
          <h3>{t("meeting.rateAndReview")}</h3>
          <MeetingReviewSection
            reviews={meeting.reviews}
            userId={userId}
            canReview={meeting.rsvped}
            onRate={handleRate}
            donationUrl={flags.donations ? (chapter?.donationUrl ?? null) : null}
          />
        </section>

        {error && <p className="error">{error}</p>}
      </div>
    );
  }

  // Laid out like a Meetup event page: hero photo with a status strip,
  // title, the group's upcoming dates as pills, date/place rows, action
  // tiles, the group card, the group's description, the topic, Hosting/Going, then the map.
  return (
    <div className="page md-page">
      {/* /meetings/mine needs sign-in - a signed-out visitor from a shared
          link has nowhere to go back to. */}
      {token && (
        <Link
          className="link-btn"
          style={{ display: "inline-block", marginBottom: 12 }}
          to="/meetings/mine"
        >
          {t("nav.backToMeetings")}
        </Link>
      )}
      {(heroImage || canceled || (token && meeting.facilitating)) && (
        <div className="md-hero">
          {heroImage && <img src={heroImage} alt={t("meeting.groupPhotoAlt")} />}
          {canceled ? (
            <div className="md-hero-strip danger">
              {meeting.movedTo ? t("meeting.moved") : t("meeting.canceled")}
            </div>
          ) : (
            token &&
            meeting.facilitating && (
              <div className="md-hero-strip">{t("meeting.youreFacilitating")}</div>
            )
          )}
        </div>
      )}

      <h2 className="md-title">
        {chapter
          ? `${flagForCountryName(chapter.country)} ${chapter.name}`.trim()
          : t("meeting.meetup")}
      </h2>

      {canceled && meeting.movedTo && (
        <Link className="btn" to={`/chapters/${chapterId}/meetings/${meeting.movedTo}`}>
          {t("meeting.goTo", { date: formatFullDate(meeting.movedTo) })}
        </Link>
      )}

      {!isPast && upcoming.length > 0 && (
        <div className="md-pills" role="list">
          {upcoming.map((m) => (
            <Link
              key={m.date}
              role="listitem"
              className={`md-pill${m.date === meeting.date ? " selected" : ""}`}
              to={`/chapters/${chapterId}/meetings/${m.date}`}
              replace
            >
              {formatPillDate(m.date)}, {formatTime12h(m.time)}
            </Link>
          ))}
        </div>
      )}

      <div className="md-rows">
        <div className="md-row">
          <span className="md-row-icon">
            <Icon name="calendar" />
          </span>
          <div className="md-row-text">
            <strong>{formatFullDate(meeting.date)}</strong>
            <span>
              {formatTime12h(meeting.time)} &middot; {tn("meeting.rsvps", meeting.rsvpCount)}
            </span>
          </div>
          {chapter && !isPast && !canceled && (
            <button
              type="button"
              className="md-row-action"
              onClick={handleAddToCalendar}
              aria-label={t("meeting.addToCalendar")}
              title={t("meeting.addToCalendar")}
            >
              <Icon name="calendarAdd" />
            </button>
          )}
        </div>
        <a className="md-row" href={mapsUrl} target="_blank" rel="noreferrer">
          <span className="md-row-icon">
            <Icon name="pin" />
          </span>
          <div className="md-row-text">
            {meeting.locationName && <strong>{meeting.locationName}</strong>}
            <span className={meeting.locationName ? undefined : "md-row-strong"}>
              {meeting.address}
            </span>
            <span>{chapter ? `${chapter.city}, ${chapter.country}` : t("meeting.viewOnMaps")}</span>
          </div>
        </a>
        {/* The topic up top, so nobody has to scroll to the bottom to see
            it - tapping it jumps to the full graphic and questions. */}
        {displayTopicName && topicHasMore ? (
          <button type="button" className="md-row" onClick={() => scrollToTopic(true)}>
            {topicThumb}
            <div className="md-row-text">
              <strong>{t("meeting.topicLine", { topic: displayTopicName })}</strong>
              <span>
                {topic?.jumpOffQuestions ? t("meeting.seeTopic") : t("meeting.seeTopicImage")}
              </span>
            </div>
            <span className="md-row-chevron">
              <Icon name="chevronDown" />
            </span>
          </button>
        ) : displayTopicName ? (
          <div className="md-row">
            {topicThumb}
            <div className="md-row-text">
              <strong>{t("meeting.topicLine", { topic: displayTopicName })}</strong>
            </div>
          </div>
        ) : (
          <div className="md-row">
            <span className="md-row-icon tbd">
              <Icon name="question" />
            </span>
            <div className="md-row-text">
              <strong>{t("meeting.topicLine", { topic: t("meeting.toBeAnnounced") })}</strong>
              {!isPast && !canceled && <span>{t("meeting.topicPostedSunday")}</span>}
            </div>
          </div>
        )}
      </div>

      {!isPast && !canceled && (
        <div className="md-primary">
          {token && meeting.facilitating ? null : token ? (
            <RsvpButton
              meeting={meeting}
              onClick={handleToggleRsvp}
              onDecline={handleDecline}
              busy={rsvpBusy}
              joinLabel={t("meeting.join")}
              leaveLabel={t("meeting.leave")}
            />
          ) : (
            <button className="btn" onClick={handleSignUpToJoin}>
              {t("group.signUpToJoin")}
            </button>
          )}
        </div>
      )}

      <div className="md-tiles">
        {canModerate && (
          <Link className="md-tile" to={`/chapters/${chapterId}/meetings/${date}/rsvps`}>
            <Icon name="people" />
            <span>{t("rsvpQueue.tile")}</span>
          </Link>
        )}
        {canModerate && !canceled && meeting.rsvpSettings.checkIn && (
          <Link className="md-tile" to={`/chapters/${chapterId}/meetings/${date}/check-in`}>
            <Icon name="checklist" />
            <span>{t("checkIn.title")}</span>
          </Link>
        )}
        {canModerate && !isPast && !canceled && (
          <Link className="md-tile" to={`/chapters/${chapterId}/meetings/${date}/edit`}>
            <Icon name="edit" />
            <span>{t("common.edit")}</span>
          </Link>
        )}
        <button type="button" className="md-tile" onClick={handleShare}>
          <Icon name="share" />
          <span>{shareStatus === "copied" ? t("common.linkCopied") : t("common.share")}</span>
        </button>
        {!canModerate && chapter && !isPast && !canceled && (
          <button type="button" className="md-tile" onClick={handleAddToCalendar}>
            <Icon name="calendarAdd" />
            <span>{t("meeting.addToCalendar")}</span>
          </button>
        )}
        {canModerate && !isPast && !canceled && (
          <button
            type="button"
            className="md-tile danger"
            onClick={() => setConfirmingCancel(true)}
          >
            <Icon name="cancel" />
            <span>{t("meeting.cancelThis")}</span>
          </button>
        )}
      </div>

      {groupCard}

      {chapter?.description && (
        <section className="md-section">
          <div
            className="chapter-description md-group-description"
            dangerouslySetInnerHTML={{ __html: renderMarkdown(chapter.description) }}
          />
        </section>
      )}

      <section
        id="topic"
        ref={topicRef}
        className={`md-section md-topic-section${topicFlash ? " flash" : ""}`}
      >
        <h3>
          {t("meeting.topic")}: {displayTopicName ?? t("meeting.tbd")}
        </h3>
        {topic?.imageUrl && topic.imageUrl !== heroImage && (
          <img className="md-topic-image" src={topic.imageUrl} alt="" />
        )}
        {topic?.jumpOffQuestions && (
          <>
            <h4>{t("topic.jumpOffQuestions")}</h4>
            <p style={{ whiteSpace: "pre-line" }}>{topic.jumpOffQuestions}</p>
          </>
        )}
      </section>

      {people}

      <section className="md-section">
        <h3>{t("editMeeting.location")}</h3>
        <div className="location-map md-map">
          <iframe
            title={t("meeting.mapFor", { address: meeting.address })}
            src={`https://www.google.com/maps?q=${encodeURIComponent(meeting.address)}&output=embed`}
            loading="lazy"
            referrerPolicy="no-referrer-when-downgrade"
          />
        </div>
        {meeting.locationName && <strong className="md-address">{meeting.locationName}</strong>}
        <span className={meeting.locationName ? "md-address-line" : "md-address"}>
          {meeting.address}
        </span>
        {(instructions.length > 0 || chapter) && (
          <div className="md-instructions">
            {chapter && (
              <span>
                {chapter.city}, {chapter.country}
              </span>
            )}
            {instructions.map((text, i) => (
              <span key={i} style={{ whiteSpace: "pre-line" }}>
                {text}
              </span>
            ))}
          </div>
        )}
        <GoogleMapsLink address={meeting.address} />
      </section>

      {isPast && meeting.status !== "canceled" && canModerate && (
        <div className="admin-panel">
          <h3>{t("meeting.attendanceAndPhoto")}</h3>
          {/* Keyed by what's saved so a refresh after Save re-seeds the
              form from the server's copy. */}
          <MeetingReportForm
            key={`${meeting.materialized}-${meeting.materialized ? meeting.attendanceCount : ""}`}
            meeting={meeting}
            onSaved={refresh}
          />
        </div>
      )}

      {isPast && meeting.status !== "canceled" && (
        <div className="admin-panel">
          <h3>{t("meeting.rateAndReview")}</h3>
          <p className="muted" style={{ marginTop: 0 }}>
            {meeting.materialized && meeting.attendanceCount !== null
              ? t("meeting.attended", { count: meeting.attendanceCount })
              : t("meeting.attendanceNotReported")}
          </p>
          {meeting.materialized && meeting.photoUrl && (
            <img
              src={meeting.photoUrl}
              alt={t("meeting.groupPhotoAlt")}
              style={{
                maxWidth: "100%",
                display: "block",
                marginBottom: 14,
                borderRadius: "var(--radius-md)",
              }}
            />
          )}
          <MeetingReviewSection
            reviews={meeting.reviews}
            userId={userId}
            canReview={meeting.rsvped}
            onRate={handleRate}
            donationUrl={flags.donations ? (chapter?.donationUrl ?? null) : null}
          />
        </div>
      )}

      {error && <p className="error">{error}</p>}

      <ConfirmDialog
        open={confirmingCancel}
        message={t("meeting.cancelConfirm")}
        confirmLabel={canceling ? t("meeting.canceling") : t("meeting.cancelMeeting")}
        danger
        busy={canceling}
        onConfirm={handleCancel}
        onCancel={() => setConfirmingCancel(false)}
      />
    </div>
  );
}
