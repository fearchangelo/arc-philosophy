import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../lib/api";
import { flagForCountryName } from "../lib/countryCodes";
import { formatMeetingDate, formatTime12h } from "../lib/formatMeeting";
import type { NearbyMeeting } from "../lib/types";
import { t, tn } from "../i18n";
import { BackLink } from "../components/BackLink";
import { usePageLoading } from "../lib/pageReady";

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

  usePageLoading(!meetings && !error);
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
          setOriginLabel(t("nearby.yourLocation"));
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
        <h2>{t("nearby.title")}</h2>
        <BackLink to="/" style={{}} />
      </div>
      {originLabel && (
        <p className="hint" style={{ marginTop: -8 }}>
          {t("nearby.groupsNear", { place: originLabel })}
        </p>
      )}

      {error && <p className="error">{error}</p>}
      {!meetings && !error && <p className="loading">{t("common.loading")}</p>}
      {meetings && meetings.length === 0 && <p className="muted">{t("nearby.none")}</p>}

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
        {/* The whole card opens this meeting (the link's ::before covers it). */}
        <Link
          to={`/chapters/${meeting.chapterId}/meetings/${meeting.date}`}
          className="nearby-meeting-title"
        >
          {flag ? `${flag} ` : ""}
          {meeting.chapterName}
        </Link>
        <span className="distance">
          {meeting.city}, {meeting.country} &middot;{" "}
          {t("groups.kmAway", { km: Math.round(meeting.distanceKm) })}
        </span>
        <span className="distance">
          {formatMeetingDate(meeting.date)} &middot; {formatTime12h(meeting.time)} &middot;{" "}
          {tn("meeting.rsvps", meeting.rsvpCount)}
        </span>
        {meeting.topicText && <span className="nearby-meeting-topic">{meeting.topicText}</span>}
      </div>
    </li>
  );
}
