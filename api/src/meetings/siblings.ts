import type { MeetingSiblings } from "./repo.js";
import type { MeetingReview, Rsvp, WaitlistEntry } from "../types.js";

// Pure lookups over one listMeetingSiblingsInRange() result - the same
// answers getRsvp/listRsvps/countRsvps/getDecline/getReview/
// isReviewDismissed/listWaitlist/listGoingMemberRsvps give, without a
// DynamoDB read per meeting. `leaders` is listLeaderIds(): Facilitators
// always count as attending (see repo.ts's leaderIds), so they're folded
// in here exactly as the per-item readers fold them in.

/** Mirrors listRsvps: stored RSVPs plus the group's Facilitators, each once. */
export function rsvpsFor(
  siblings: MeetingSiblings,
  leaders: readonly string[],
  chapterId: string,
  date: string,
): Rsvp[] {
  const stored = siblings.rsvps.filter((r) => r.date === date);
  const leaderSet = new Set(leaders);
  const storedIds = new Set(stored.map((r) => r.userId));
  return [
    ...stored.map((r) => (leaderSet.has(r.userId) ? { ...r, facilitator: true } : r)),
    ...leaders
      .filter((id) => !storedIds.has(id))
      .map((userId) => ({ chapterId, date, userId, rsvpAt: "", facilitator: true })),
  ];
}

/** Mirrors getRsvp. */
export function rsvpFor(
  siblings: MeetingSiblings,
  leaders: readonly string[],
  chapterId: string,
  date: string,
  userId: string,
): Rsvp | undefined {
  if (!userId) return undefined;
  const stored = siblings.rsvps.find((r) => r.date === date && r.userId === userId);
  if (!leaders.includes(userId)) return stored;
  return { chapterId, date, userId, rsvpAt: stored?.rsvpAt ?? "", facilitator: true };
}

/** Mirrors listGoingMemberRsvps: members who RSVP'd themselves, Facilitators left out. */
export function goingMembersFor(
  siblings: MeetingSiblings,
  leaders: readonly string[],
  date: string,
): Rsvp[] {
  return siblings.rsvps.filter((r) => r.date === date && !leaders.includes(r.userId));
}

/** Mirrors listWaitlist: first in line first. */
export function waitlistFor(siblings: MeetingSiblings, date: string): WaitlistEntry[] {
  return siblings.waitlist
    .filter((w) => w.date === date)
    .sort((a, b) => a.joinedAt.localeCompare(b.joinedAt));
}

export function declinedFor(siblings: MeetingSiblings, date: string, userId: string): boolean {
  return siblings.declines.some((d) => d.date === date && d.userId === userId);
}

export function reviewsFor(siblings: MeetingSiblings, date: string): MeetingReview[] {
  return siblings.reviews.filter((r) => r.date === date);
}

export function reviewFor(
  siblings: MeetingSiblings,
  date: string,
  userId: string,
): MeetingReview | undefined {
  return siblings.reviews.find((r) => r.date === date && r.userId === userId);
}

export function reviewDismissedFor(
  siblings: MeetingSiblings,
  date: string,
  userId: string,
): boolean {
  return siblings.dismissedReviews.some((d) => d.date === date && d.userId === userId);
}

/** The smallest and largest of a non-empty list of YYYY-MM-DD dates. */
export function dateRange(dates: readonly string[]): { from: string; to: string } {
  const sorted = [...dates].sort();
  return { from: sorted[0], to: sorted[sorted.length - 1] };
}
