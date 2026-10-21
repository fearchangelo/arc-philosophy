import { getChapter, listChapters } from "../chapters/repo.js";
import { getEffectiveTopic } from "../topics/repo.js";
import { topicWeekId } from "../topics/week.js";
import { countRsvps, listUpcomingMeetings } from "./repo.js";

// A regional radius, not "anywhere in the world" - the point (per the
// product ask) is "if it's Hamilton, show Burlington/Toronto/Niagara
// Falls", not every chapter on the planet sorted by distance. Capped
// separately by chapter count too, so one extremely dense region (many
// chapters within the radius) can't turn this into dozens of parallel
// DynamoDB round trips.
const NEARBY_RADIUS_KM = 300;
const MAX_CHAPTERS_CHECKED = 20;
const MAX_RESULTS = 20;

export interface NearbyMeeting {
  chapterId: string;
  chapterName: string;
  /** The group's logo - the card's picture on Meetings near me. */
  logoUrl: string | null;
  city: string;
  country: string;
  distanceKm: number;
  date: string;
  time: string;
  /** Where the meeting is (a venue name or a street address). */
  address: string;
  rsvpCount: number;
  topicText: string | null;
  topicImageUrl: string | null;
}

// Home.tsx's "Find more meetings" link (Get Started panel) - the soonest
// upcoming meeting from every active chapter (see the filter below for
// when the reference chapter itself is included) within
// NEARBY_RADIUS_KM of the given origin, each paired with the topic that'll
// actually be live that week (a meeting 2 weeks out doesn't necessarily
// share this week's topic - getEffectiveTopic is keyed by the meeting's
// own week, not "now"). One chapter contributes at most one meeting (its
// next one), not every future occurrence - this is "what's nearby
// happening soon", not a full second calendar.
//
// `origin` is the caller's real device location (NearbyMeetings.tsx's own
// geolocation prompt, same pattern ChapterDirectory.tsx already uses) -
// "near me" should mean where the member actually is right now, not where
// their first-joined chapter happens to be, which reads as arbitrary/wrong
// the moment it doesn't match (a member living in Hamilton but who joined
// the Toronto chapter first, say). Omitted only as a fallback when
// geolocation was denied/unavailable, in which case the chapter's own
// coordinates stand in - same graceful-degradation shape as
// ChapterDirectory.tsx's own fallback.
export async function listNearbyMeetings(
  chapterId: string,
  origin?: { lat: number; lng: number },
): Promise<NearbyMeeting[]> {
  const home = await getChapter(chapterId);
  if (!home) return [];

  const nearby = (await listChapters(origin ?? { lat: home.lat, lng: home.lng }))
    // Searching around the member's real location, their own group's next
    // meeting counts too (a member with nothing booked was otherwise shown
    // nothing, even with their own group meeting next week). Searching
    // around the group's own coordinates (no location), it's "other groups
    // near mine", so it's left out.
    .filter((c) => origin !== undefined || c.id !== chapterId)
    .filter((c) => c.status !== "inactive")
    .filter((c) => (c.distanceKm ?? Infinity) <= NEARBY_RADIUS_KM)
    .slice(0, MAX_CHAPTERS_CHECKED);

  const results = await Promise.all(
    nearby.map(async (c): Promise<NearbyMeeting | null> => {
      // listChapters (above) only returns the denormalized directory copy
      // - no timezone on it - so each candidate's own real Chapter record
      // is needed for listUpcomingMeetings to decide past/upcoming
      // correctly. Bounded by MAX_CHAPTERS_CHECKED, same as every other
      // per-candidate lookup already happening in this loop.
      const full = await getChapter(c.id);
      if (!full) return null;
      const [next] = await listUpcomingMeetings(c.id, full.timezone);
      if (!next) return null;

      const [topic, rsvpCount] = await Promise.all([
        getEffectiveTopic(c.id, topicWeekId(new Date(next.date))),
        countRsvps(c.id, next.date),
      ]);

      return {
        chapterId: c.id,
        chapterName: c.name,
        logoUrl: full.logoUrl,
        city: c.city,
        country: c.country,
        distanceKm: c.distanceKm!,
        date: next.date,
        time: next.time,
        address: next.address,
        rsvpCount,
        topicText: topic?.text ?? null,
        topicImageUrl: topic?.imageUrl ?? null,
      };
    }),
  );

  return results
    .filter((m): m is NearbyMeeting => m !== null)
    .sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time))
    .slice(0, MAX_RESULTS);
}
