import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../lib/api";
import { flagForCountryName } from "../lib/countryCodes";
import { formatMeetingDate, formatTime12h } from "../lib/formatMeeting";
import type { NearbyMeeting } from "../lib/types";

// Home.tsx's "Find more meetings" link (Get Started panel / "Your upcoming
// meetings") - browses meetings happening soon in *other* groups near the
// member's own, not just the ones they've joined. Reference point is the
// member's first joined group (same "which chapter am I near" convention
// Home.tsx already uses for its onboarding "Join a meeting" link), not raw
// device geolocation - "near Hamilton" should mean near the Hamilton
// group specifically, regardless of where the phone itself currently is.
export function NearbyMeetings() {
  const [homeChapterName, setHomeChapterName] = useState<string | null>(null);
  const [meetings, setMeetings] = useState<NearbyMeeting[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .getMyMemberships()
      .then(async (chapterIds) => {
        if (chapterIds.length === 0) {
          setMeetings([]);
          return;
        }
        const homeId = chapterIds[0];
        const [home, nearby] = await Promise.all([
          api.getChapter(homeId),
          api.listNearbyMeetings(homeId),
        ]);
        setHomeChapterName(home.name);
        setMeetings(nearby);
      })
      .catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)));
  }, []);

  return (
    <div className="page">
      <div className="page-header">
        <h2>Upcoming meetups in your area</h2>
        <Link className="link-btn" to="/">
          &larr; Back home
        </Link>
      </div>
      {homeChapterName && (
        <p className="hint" style={{ marginTop: -8 }}>
          Groups near {homeChapterName}.
        </p>
      )}

      {error && <p className="error">{error}</p>}
      {!meetings && !error && <p className="loading">Loading&hellip;</p>}
      {meetings && meetings.length === 0 && (
        <p className="muted">No upcoming meetups nearby right now - check back soon.</p>
      )}

      {meetings && meetings.length > 0 && (
        <ul className="nearby-meeting-list">
          {meetings.map((m) => (
            <NearbyMeetingCard key={m.chapterId} meeting={m} />
          ))}
        </ul>
      )}
    </div>
  );
}

function NearbyMeetingCard({ meeting }: { meeting: NearbyMeeting }) {
  const flag = flagForCountryName(meeting.country);
  return (
    <li className="nearby-meeting-card">
      {meeting.topicImageUrl && (
        <img className="nearby-meeting-thumb" src={meeting.topicImageUrl} alt="" />
      )}
      <div className="nearby-meeting-info">
        <Link to={`/chapters/${meeting.chapterId}`} className="nearby-meeting-title">
          {flag ? `${flag} ` : ""}
          {meeting.chapterName}
        </Link>
        <span className="distance">
          {meeting.city}, {meeting.country} &middot; {Math.round(meeting.distanceKm)} km away
        </span>
        <span className="distance">
          {formatMeetingDate(meeting.date)} &middot; {formatTime12h(meeting.time)} &middot;{" "}
          {meeting.rsvpCount} RSVP{meeting.rsvpCount === 1 ? "" : "s"}
        </span>
        {meeting.topicText && <span className="nearby-meeting-topic">{meeting.topicText}</span>}
      </div>
    </li>
  );
}
