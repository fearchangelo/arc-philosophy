import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../lib/api";
import { flagForCountryName } from "../lib/countryCodes";
import { formatMeetingDate, formatTime12h } from "../lib/formatMeeting";
import type { NearbyMeeting } from "../lib/types";

// Home.tsx's "Find more meetings" link (Get Started panel / "Your upcoming
// meetings") - browses meetings happening soon in *other* groups near
// wherever the member actually is right now, via the browser's own
// geolocation (same prompt-and-fallback pattern as ChapterDirectory.tsx's
// "Find a group near you"). Falls back to the member's first joined
// group's own coordinates only if geolocation is denied/unavailable -
// showing "near <group name>" as a fallback origin the member can
// recognize, not as the primary behavior (a member who joined the Toronto
// group first but lives in Hamilton should see Hamilton-area meetups, not
// Toronto-area ones, whenever their device can actually say where they are).
export function NearbyMeetings() {
  const [originLabel, setOriginLabel] = useState<string | null>(null);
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

        function useDeviceLocation(pos: GeolocationPosition) {
          setOriginLabel("your current location");
          api
            .listNearbyMeetings(homeId, {
              lat: pos.coords.latitude,
              lng: pos.coords.longitude,
            })
            .then(setMeetings)
            .catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)));
        }

        function useHomeChapter() {
          api
            .getChapter(homeId)
            .then((home) => setOriginLabel(home.name))
            .catch(() => {});
          api
            .listNearbyMeetings(homeId)
            .then(setMeetings)
            .catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)));
        }

        if (navigator.geolocation) {
          navigator.geolocation.getCurrentPosition(useDeviceLocation, useHomeChapter, {
            timeout: 5000,
          });
        } else {
          useHomeChapter();
        }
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
      {originLabel && (
        <p className="hint" style={{ marginTop: -8 }}>
          Groups near {originLabel}.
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
