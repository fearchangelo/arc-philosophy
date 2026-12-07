import type { ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import { setPostLoginChapter, SIGN_IN_PATH } from "../lib/auth";
import { flagForCountryName } from "../lib/countryCodes";
import { formatTime12h } from "../lib/formatMeeting";
import type { Chapter, Meeting } from "../lib/types";
import { locale, t, tn } from "../i18n";

// The group page, the group's Next meetings screen and a meeting's own page
// share these, so the three always look the same: the group's title, and
// one meeting card (date line, topic with its picture, how many are going,
// then - where shown - the map and the venue with Directions).

// "🇨🇦 Vancouver" - the page title on all three screens.
export function GroupTitle({ chapter }: { chapter: Pick<Chapter, "name" | "country"> }) {
  const flag = flagForCountryName(chapter.country);
  return (
    <h2 className="gp-title">
      {flag && <span aria-hidden="true">{flag}</span>}
      {chapter.name}
    </h2>
  );
}

// What a card needs from a meeting - a full Meeting, or a Meetings near me
// entry (no venue name or notes there).
type CardMeeting = Pick<Meeting, "date" | "time" | "rsvpCount" | "address"> &
  Partial<Pick<Meeting, "locationName" | "instructions">>;

// "Thursday · October 22 · 6:30 PM", shown in accent caps.
function whenLine(meeting: CardMeeting): string {
  const d = new Date(`${meeting.date}T00:00:00Z`);
  const weekday = d.toLocaleDateString(locale(), { timeZone: "UTC", weekday: "long" });
  const monthDay = d.toLocaleDateString(locale(), {
    timeZone: "UTC",
    month: "long",
    day: "numeric",
  });
  return `${weekday} · ${monthDay} · ${formatTime12h(meeting.time)}`;
}

// Some meetings store the venue's name as their address (no street) - when
// it's the group's saved venue, the group's saved street address goes under
// it and is what the map and Directions use.
export function meetingVenue(meeting: CardMeeting, chapter: Chapter | null) {
  const isSavedVenueName =
    !meeting.locationName &&
    Boolean(chapter?.defaultMeetingLocationName) &&
    meeting.address.trim().toLowerCase() ===
      chapter?.defaultMeetingLocationName?.trim().toLowerCase();
  const name = meeting.locationName ?? meeting.address;
  const street = meeting.locationName
    ? meeting.address
    : isSavedVenueName
      ? (chapter?.defaultMeetingAddress ?? null)
      : null;
  const mapQuery =
    street && isSavedVenueName
      ? `${meeting.address}, ${street}, ${chapter?.city ?? ""}`
      : meeting.address;
  // Under the venue name, one per line: its street, then any notes
  // ("Near Fatburger").
  const lines = [street, chapter?.meetingInstructions, meeting.instructions].filter(
    Boolean,
  ) as string[];
  return {
    name,
    lines,
    mapQuery,
    directionsUrl: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(mapQuery)}`,
  };
}

export function MeetingCard({
  meeting,
  chapter,
  topicName,
  topicImageUrl,
  heading,
  linkTo,
  largePicture = false,
  showLocationLine = false,
  showVenue = false,
  goingNote,
  locationNote,
  footer,
}: {
  meeting: CardMeeting;
  chapter: Chapter | null;
  topicName: string | null;
  topicImageUrl: string | null;
  /** Replaces the topic as the headline - "🇨🇦 Vancouver" on Meetings near
   *  me, where topicImageUrl is the group's logo instead. */
  heading?: ReactNode;
  /** The topic/summary links here (the meeting's page) when set. */
  linkTo?: string;
  /** The meeting's own page: the topic picture large, above the title. */
  largePicture?: boolean;
  /** The group page: the venue's name on its own line under "N going". */
  showLocationLine?: boolean;
  /** Next meetings and the meeting page: map, venue and Directions. */
  showVenue?: boolean;
  /** After "N going" - "including you", "You're facilitating". */
  goingNote?: ReactNode;
  /** After the venue's name on the location line - "12 km away". */
  locationNote?: ReactNode;
  /** Under the summary - RSVP hints and the like. */
  footer?: ReactNode;
}) {
  const venue = meetingVenue(meeting, chapter);
  // Signed out, the API leaves the address empty (api/src/meetings/
  // hide-location.ts) - "Log in to view the location" goes in its place.
  const locationHidden = !meeting.address;
  const navigate = useNavigate();
  function logInForLocation() {
    if (chapter?.id) setPostLoginChapter(chapter.id);
    navigate(SIGN_IN_PATH);
  }
  const title = topicName ?? t("meeting.toBeAnnounced");
  const summary = (
    <>
      <span className="cm-when">{whenLine(meeting)}</span>
      {largePicture && topicImageUrl && <img className="mc-picture" src={topicImageUrl} alt="" />}
      <span className="mc-topic-row">
        {!largePicture &&
          (topicImageUrl ? (
            <img className="mc-thumb" src={topicImageUrl} alt="" />
          ) : (
            <span className="mc-thumb placeholder" aria-hidden="true">
              Φ
            </span>
          ))}
        <span className="mc-topic-text">
          <span className="cm-topic">{heading ?? title}</span>
          <span className="mc-going">
            <strong>{tn("meetings.going", meeting.rsvpCount)}</strong>
            {goingNote && <> · {goingNote}</>}
          </span>
          {showLocationLine && (
            <span className="mc-location">
              {locationHidden ? t("meeting.logInForLocation") : venue.name}
              {locationNote && <> · {locationNote}</>}
            </span>
          )}
        </span>
      </span>
    </>
  );

  return (
    <article className="cm-card">
      {linkTo ? (
        <Link className="cm-card-top mc-link" to={linkTo}>
          {summary}
        </Link>
      ) : (
        <div className="cm-card-top">{summary}</div>
      )}
      {footer && <div className="mc-footer">{footer}</div>}
      {showVenue && locationHidden && (
        <div className="cm-venue">
          <div>
            <strong>{t("meeting.logInForLocation")}</strong>
          </div>
          <button type="button" className="cm-directions" onClick={logInForLocation}>
            {t("meeting.logIn")}
          </button>
        </div>
      )}
      {showVenue && !locationHidden && (
        <>
          <div className="cm-map">
            <iframe
              title={t("meeting.mapFor", { address: meeting.address })}
              src={`https://www.google.com/maps?q=${encodeURIComponent(venue.mapQuery)}&output=embed`}
              loading="lazy"
              referrerPolicy="no-referrer-when-downgrade"
            />
          </div>
          <div className="cm-venue">
            <div>
              <strong>{venue.name}</strong>
              {venue.lines.map((line, i) => (
                <span key={i} style={{ whiteSpace: "pre-line" }}>
                  {line}
                </span>
              ))}
            </div>
            <a
              className="cm-directions"
              href={venue.directionsUrl}
              target="_blank"
              rel="noreferrer"
            >
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="m3 11 19-9-9 19-2-8-8-2z" />
              </svg>
              {t("meetings.directions")}
            </a>
          </div>
        </>
      )}
    </article>
  );
}

// A full-width row link: icon, label, chevron ("First time?", "View all
// upcoming meetings").
export function RowLink({
  to,
  icon,
  children,
}: {
  to: string;
  icon: "info" | "calendar";
  children: ReactNode;
}) {
  return (
    <Link className="cm-guide" to={to}>
      <svg viewBox="0 0 24 24" aria-hidden="true" className="cm-guide-icon">
        {icon === "info" ? (
          <>
            <circle cx="12" cy="12" r="9" />
            <path d="M12 16v-4M12 8h.01" />
          </>
        ) : (
          <>
            <rect x="3" y="5" width="18" height="16" rx="2" />
            <path d="M16 3v4M8 3v4M3 10h18" />
          </>
        )}
      </svg>
      <span>{children}</span>
      <svg viewBox="0 0 24 24" aria-hidden="true" className="cm-guide-chevron">
        <path d="m9 6 6 6-6 6" />
      </svg>
    </Link>
  );
}
