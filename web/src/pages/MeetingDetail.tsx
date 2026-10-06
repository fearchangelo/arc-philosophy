import { useEffect, useState } from "react";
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
import { isFirstEverRsvp } from "../lib/firstRsvp";
import { formatTime12h } from "../lib/formatMeeting";
import { renderMarkdown } from "../lib/renderMarkdown";
import { localizedPath, shareLink } from "../lib/share";
import { publicUrl } from "../lib/platform";
import { addToCalendar } from "../lib/native";
import { useFeatureFlags } from "../lib/useFeatureFlags";
import type {
  Chapter,
  Facilitator,
  Meeting,
  Membership,
  MeetingWithReviews,
  RsvpEntry,
} from "../lib/types";
import { initials } from "../lib/initials";
import { flagForCountryName } from "../lib/countryCodes";
import { locale, t, tn } from "../i18n";

function formatPillDate(date: string): string {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString(locale(), {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

// Line icons for the info rows and action tiles - drawn in the accent
// color like the rest of the app's chrome.
function Icon({
  name,
}: {
  name: "calendar" | "calendarAdd" | "pin" | "people" | "edit" | "share" | "cancel";
}) {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {(name === "calendar" || name === "calendarAdd") && (
        <>
          <rect x="3.5" y="5" width="17" height="15.5" rx="2.5" />
          <path d="M8 3v4M16 3v4M3.5 10h17" />
          {name === "calendarAdd" && <path d="M12 13v5M9.5 15.5h5" />}
        </>
      )}
      {name === "pin" && (
        <>
          <path d="M12 21s-6.5-6.2-6.5-11.2a6.5 6.5 0 0 1 13 0C18.5 14.8 12 21 12 21z" />
          <circle cx="12" cy="9.8" r="2.4" />
        </>
      )}
      {name === "people" && (
        <>
          <circle cx="9" cy="8" r="3.2" />
          <path d="M3 19.5a6 6 0 0 1 12 0" />
          <path d="M15.5 5.2a3 3 0 0 1 0 5.6M17.5 14a5.5 5.5 0 0 1 3.5 5.5" />
        </>
      )}
      {name === "edit" && <path d="M4 20h4l10.5-10.5a2.1 2.1 0 0 0-4-4L4 16v4zM13.5 6.5l4 4" />}
      {name === "share" && (
        <>
          <path d="M12 3v12M7.5 7.5 12 3l4.5 4.5" />
          <path d="M5 12v7a1.5 1.5 0 0 0 1.5 1.5h11A1.5 1.5 0 0 0 19 19v-7" />
        </>
      )}
      {name === "cancel" && (
        <>
          <circle cx="12" cy="12" r="8.5" />
          <path d="m9 9 6 6M15 9l-6 6" />
        </>
      )}
    </svg>
  );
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
  const [showAttendees, setShowAttendees] = useState(false);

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

  async function handleToggleRsvp() {
    if (!chapterId || !date || !meeting) return;
    setRsvpBusy(true);
    setError(null);
    try {
      if (meeting.rsvped) {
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

  const isPast = meeting.date < new Date().toISOString().slice(0, 10);
  const topicName = meeting.materialized ? meeting.topic : null;
  // Its own topic's catalog details come with the meeting (topicDetail,
  // matched server-side - plain Members can't load the catalog itself); no
  // topic of its own falls back to the chapter's weekly topic for that
  // week (meeting.effectiveTopic) instead of "TBD".
  const topic = topicName
    ? {
        imageUrl: meeting.topicDetail?.imageUrl ?? null,
        description: meeting.topicDetail?.description ?? null,
        jumpOffQuestions: meeting.topicDetail?.jumpOffQuestions ?? null,
      }
    : meeting.effectiveTopic;
  const displayTopicName = topicName ?? meeting.effectiveTopic?.text ?? null;

  const heroImage = chapter?.groupPhotoUrl ?? chapter?.logoUrl ?? topic?.imageUrl ?? null;
  const canceled = meeting.status === "canceled";
  const instructions = [chapter?.meetingInstructions, meeting.instructions].filter(Boolean);
  const mapsUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(meeting.address)}`;

  // Laid out like a Meetup event page: hero photo with a status strip,
  // title, the group's upcoming dates as pills, date/place rows, action
  // tiles, the group card, the topic, Hosting/Going, then the map.
  return (
    <div className="page md-page">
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
        {chapter ? t("meeting.calendarTitle", { name: chapter.name }) : t("meeting.meetup")}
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
            <strong>{meeting.address}</strong>
            <span>{chapter ? `${chapter.city}, ${chapter.country}` : t("meeting.viewOnMaps")}</span>
          </div>
        </a>
      </div>

      {!isPast && !canceled && (
        <div className="md-primary">
          {token && meeting.facilitating ? null : token ? (
            <button
              className={meeting.rsvped ? "btn outline" : "btn"}
              onClick={handleToggleRsvp}
              disabled={rsvpBusy}
            >
              {meeting.rsvped ? t("meeting.leave") : t("meeting.join")}
            </button>
          ) : (
            <button className="btn" onClick={handleSignUpToJoin}>
              {t("group.signUpToJoin")}
            </button>
          )}
        </div>
      )}

      <div className="md-tiles">
        {canModerate && (
          <button
            type="button"
            className={`md-tile${showAttendees ? " active" : ""}`}
            onClick={() => setShowAttendees((v) => !v)}
          >
            <Icon name="people" />
            <span>{showAttendees ? t("meeting.hideRsvps") : t("meeting.viewRsvps")}</span>
          </button>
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

      {canModerate && showAttendees && (
        <div className="md-attendees">
          {!rsvps && <p className="loading">{t("common.loading")}</p>}
          {rsvps && rsvps.length === 0 && <p className="muted">{t("meeting.noRsvps")}</p>}
          {rsvps && rsvps.length > 0 && (
            <ul>
              {rsvps.map((r) => (
                <li key={r.userId}>
                  <Avatar name={r.userName} />
                  <span>{r.userName}</span>
                  {r.facilitator && <span className="muted">{t("roles.facilitator")}</span>}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {chapter && (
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
      )}

      <section className="md-section">
        <h3>
          {t("meeting.topic")}: {displayTopicName ?? t("meeting.tbd")}
        </h3>
        {topic?.imageUrl && topic.imageUrl !== heroImage && (
          <img className="md-topic-image" src={topic.imageUrl} alt="" />
        )}
        {topic?.description && <p>{topic.description}</p>}
        {topic?.jumpOffQuestions && (
          <>
            <h4>{t("topic.jumpOffQuestions")}</h4>
            <p style={{ whiteSpace: "pre-line" }}>{topic.jumpOffQuestions}</p>
          </>
        )}
        {!topic?.description && !topic?.jumpOffQuestions && chapter?.description && (
          <div
            className="chapter-description md-group-description"
            dangerouslySetInnerHTML={{ __html: renderMarkdown(chapter.description) }}
          />
        )}
      </section>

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
        <strong className="md-address">{meeting.address}</strong>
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
