import { useEffect, useState } from "react";
import { api } from "../lib/api";
import { flagForCountryName } from "../lib/countryCodes";
import type { NearbyMeeting } from "../lib/types";
import { t } from "../i18n";
import { BackLink } from "../components/BackLink";
import { MeetingCard } from "../components/MeetingCard";
import { usePageLoading } from "../lib/pageReady";
import { currentPosition } from "../lib/geolocation";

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

        // Device location when the browser gives one in time, else the
        // home group's city (lib/geolocation.ts on why it must not wait).
        const near = await currentPosition();
        if (near) {
          setOriginLabel(t("nearby.yourLocation"));
        } else {
          api
            .getChapter(homeId)
            .then((home) => setOriginLabel(home.name))
            .catch(() => {});
        }
        setMeetings(await api.listNearbyMeetings(homeId, near ?? undefined));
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
        <div>
          {meetings.map((m) => (
            <NearbyMeetingCard key={m.chapterId} meeting={m} />
          ))}
        </div>
      )}
    </div>
  );
}

// The same card as the group page's Next meeting, with the group (flag and
// name, its logo) in place of the topic.
function NearbyMeetingCard({ meeting }: { meeting: NearbyMeeting }) {
  const flag = flagForCountryName(meeting.country);
  return (
    <MeetingCard
      meeting={meeting}
      chapter={null}
      topicName={meeting.chapterName}
      topicImageUrl={meeting.logoUrl}
      heading={
        <>
          {flag && <span aria-hidden="true">{flag} </span>}
          {meeting.chapterName}
        </>
      }
      linkTo={`/chapters/${meeting.chapterId}/meetings/${meeting.date}`}
      showLocationLine
      locationNote={t("groups.kmAway", { km: Math.round(meeting.distanceKm) })}
    />
  );
}
