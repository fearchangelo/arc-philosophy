// Meetings: the recurrence rule, upcoming/past lists, a single meeting, edits, cancellation, RSVPs and reviews.

import { isAdmin } from "../../lib/authz.js";
import { hasMeetingStarted } from "../../lib/timezone.js";
import * as chapters from "../../chapters/repo.js";
import * as membership from "../../chapters/membership-repo.js";
import * as meetings from "../../meetings/repo.js";
import * as nearbyMeetings from "../../meetings/nearby.js";
import * as reviews from "../../meetings/reviews-repo.js";
import * as tracking from "../../meetings/rsvp-tracking.js";
import * as attendance from "../../meetings/attendance.js";
import { parseRsvpSettings, rsvpsClosed } from "../../meetings/rsvp-settings.js";
import * as locations from "../../locations/repo.js";
import * as audit from "../../admin/audit-repo.js";
import * as topics from "../../topics/repo.js";
import { topicWeekId } from "../../topics/week.js";
import * as topicCatalog from "../../topic-catalog/repo.js";
import { createUploadUrl } from "../../media/presign.js";
import * as flags from "../../flags/repo.js";
import * as notifications from "../../notifications/repo.js";
import { publishMeetingOgSnapshots } from "../../meetings/og-snapshot.js";
import { HttpError, json } from "../respond.js";
import {
  cancelAndNotify,
  notifyRsvpdMembers,
  parsePositiveInt,
  requireLeaderOrAdmin,
  requireMember,
  toHttpError,
  type RouteTable,
  parseBody,
} from "./common.js";
import type { EffectiveTopic } from "../../types.js";
import {
  dateRange,
  declinedFor,
  goingMembersFor,
  reviewsFor,
  rsvpFor,
  rsvpsFor,
  waitlistFor,
} from "../../meetings/siblings.js";
import { z } from "zod";
import { clockTime, httpUrl, isoDate, nonEmpty, text, weekday } from "./validate.js";
import { hideMeetingLocation } from "../../meetings/hide-location.js";

// rsvpSettings stays z.unknown(): rsvp-settings.ts's parseRsvpSettings
// is its parser (and null means "none"/"back to the series' settings").
const recurrenceSchema = z.object({
  dayOfWeek: weekday,
  time: clockTime,
  address: nonEmpty.max(500),
  intervalWeeks: z.coerce.number().int().min(1).max(52).optional(),
  startDate: isoDate.optional(),
  alternateDayOfWeek: weekday.nullish(),
  instructions: text(2000).nullish(),
  rsvpSettings: z.unknown().optional(),
});

const newMeetingSchema = z.object({
  date: isoDate,
  time: clockTime,
  address: nonEmpty.max(500),
  topic: text(300).optional(),
  instructions: text(2000).nullish(),
  rsvpSettings: z.unknown().optional(),
});

const meetingEditsSchema = z.object({
  date: isoDate.optional(),
  time: clockTime.optional(),
  address: nonEmpty.max(500).optional(),
  topic: text(300).nullish(),
  instructions: text(2000).nullish(),
  // "" or null: back to the group photo.
  imageUrl: z.union([httpUrl, z.literal("")]).nullish(),
  rsvpSettings: z.unknown().optional(),
});

export const routes: RouteTable = {
  "GET /chapters/{chapterId}/recurrence": async ({ userId, p }) => {
    // No requireMember - fully public (infra/lib/constructs/api.ts's
    // publicRoutes), so even a signed-out visitor previewing/sharing
    // this chapter's link sees "meets every Thursday at 7pm" - but not
    // where (meetings/hide-location.ts).
    const rule = (await meetings.getRecurrence(p.chapterId!)) ?? null;
    return json(200, rule && !userId ? hideMeetingLocation(rule) : rule);
  },

  "PUT /chapters/{chapterId}/recurrence": async ({ event, claims, userId, p }) => {
    await requireLeaderOrAdmin(claims, p.chapterId!, userId);
    const b = parseBody(event, recurrenceSchema);
    // instructions is only ever honored when the meetingInstructions
    // flag is on - silently dropped rather than rejecting the whole
    // request, since setting a recurrence at all isn't itself gated.
    const instructionsAllowed = (await flags.getFlags()).meetingInstructions;
    // Left out of the body = keep the series' current settings, so an
    // older client saving the schedule can't silently switch them off.
    const rsvpSettings =
      b.rsvpSettings === undefined
        ? ((await meetings.getRecurrence(p.chapterId!))?.rsvpSettings ?? null)
        : b.rsvpSettings === null
          ? null
          : await toHttpError(async () => parseRsvpSettings(b.rsvpSettings), 400);
    await meetings.setRecurrence({
      chapterId: p.chapterId!,
      dayOfWeek: b.dayOfWeek,
      time: b.time,
      address: b.address,
      intervalWeeks: b.intervalWeeks ?? 1,
      startDate: b.startDate ?? new Date().toISOString().slice(0, 10),
      alternateDayOfWeek: b.alternateDayOfWeek ?? null,
      instructions: instructionsAllowed ? b.instructions || null : null,
      rsvpSettings,
    });
    await audit.record(userId, "meeting.recurrence.set", p.chapterId!);
    // The new schedule's dates get their WhatsApp/etc. link previews.
    await publishMeetingOgSnapshots(p.chapterId!);
    return json(204, {});
  },

  "DELETE /chapters/{chapterId}/recurrence": async ({ claims, userId, p }) => {
    await requireLeaderOrAdmin(claims, p.chapterId!, userId);
    await meetings.removeRecurrence(p.chapterId!);
    await audit.record(userId, "meeting.recurrence.remove", p.chapterId!);
    return json(204, {});
  },

  "GET /chapters/{chapterId}/meetings": async ({ userId, p, q }) => {
    // No requireMember - fully public (infra/lib/constructs/api.ts's
    // publicRoutes), so a signed-out visitor previewing/sharing this
    // chapter's link sees the next meeting and its RSVP count too.
    const chapterForMeetings = await chapters.getChapter(p.chapterId!);
    // No chapter found is the same "nothing to show" as before this
    // needed a timezone - not a new 404, since this route never
    // checked chapter existence either (a bogus id just matched
    // nothing in listUpcomingMeetings' own query).
    if (!chapterForMeetings) return json(200, []);
    const daysAhead = parsePositiveInt(q.daysAhead);
    const [list, ruleForMeetings, venues] = await Promise.all([
      meetings.listUpcomingMeetings(p.chapterId!, chapterForMeetings.timezone, daysAhead),
      meetings.getRecurrence(p.chapterId!),
      locations.listLocations(p.chapterId!),
    ]);
    if (list.length === 0) return json(200, []);
    // Enriched per-caller so a Member can tell whether they've already
    // RSVP'd, and with the RSVP count (visible to everyone) - the RSVP
    // *list* itself stays Leader/Admin-only (SPEC.md's Meetings
    // section). One Query covers every meeting's RSVPs, "not going"
    // answers and waitlist (meetings/siblings.ts), plus the group's
    // Facilitators once - not four or five reads per row.
    // A Facilitator of this chapter is always rsvped (meetings/repo.ts's
    // leaderIds) - `facilitating` tells the web app to say so instead
    // of offering Withdraw.
    const { from, to } = dateRange(list.map((m) => m.date));
    const [siblings, leaders] = await Promise.all([
      meetings.listMeetingSiblingsInRange(p.chapterId!, from, to),
      meetings.listLeaderIds(p.chapterId!),
    ]);
    // The topic live for *this meeting's own* week, not necessarily
    // "this week" - a meeting further out won't share the current
    // one once topics are ever scheduled ahead of time (today they
    // aren't, so this is null/"TBD" past the current week). One read
    // per distinct week, not per meeting.
    const topicByWeek = new Map<string, Promise<EffectiveTopic | null>>();
    const topicFor = (date: string) => {
      const weekId = topicWeekId(new Date(`${date}T00:00:00Z`));
      let pending = topicByWeek.get(weekId);
      if (!pending) {
        pending = (async () => (await topics.getEffectiveTopic(p.chapterId!, weekId)) ?? null)();
        topicByWeek.set(weekId, pending);
      }
      return pending;
    };
    const withRsvp = await Promise.all(
      list.map(async (m) => {
        const rsvp = rsvpFor(siblings, leaders, p.chapterId!, m.date, userId);
        return {
          ...m,
          ...(await attendance.rsvpStateFor(
            m,
            ruleForMeetings,
            chapterForMeetings.timezone,
            userId,
            {
              going: goingMembersFor(siblings, leaders, m.date),
              waitlist: waitlistFor(siblings, m.date),
            },
          )),
          rsvped: Boolean(rsvp),
          facilitating: Boolean(rsvp?.facilitator),
          declined: Boolean(userId && declinedFor(siblings, m.date, userId)),
          rsvpCount: rsvpsFor(siblings, leaders, p.chapterId!, m.date).length,
          locationName: locations.venueNameFor(venues, m.address),
          effectiveTopic: await topicFor(m.date),
        };
      }),
    );
    return json(200, userId ? withRsvp : withRsvp.map(hideMeetingLocation));
  },

  "GET /chapters/{chapterId}/nearby-meetings": async ({ userId, p, q }) => {
    // No requireMember - same public tier as the meetings list above.
    // Home.tsx's "Find more meetings" link: the soonest upcoming
    // meeting from every other active chapter within a regional radius
    // of the caller's real location when given (lat/lng - the browser's
    // own geolocation, same optional-override pattern as GET
    // /chapters), else this chapter's own coordinates (see
    // meetings/nearby.ts).
    const origin = q.lat && q.lng ? { lat: Number(q.lat), lng: Number(q.lng) } : undefined;
    const nearby = await nearbyMeetings.listNearbyMeetings(p.chapterId!, origin);
    return json(200, userId ? nearby : nearby.map(hideMeetingLocation));
  },

  "GET /chapters/{chapterId}/meetings/past": async ({ claims, userId, p, q }) => {
    await requireMember(claims, p.chapterId!, userId);
    const chapterForPast = await chapters.getChapter(p.chapterId!);
    if (!chapterForPast) return json(200, []);
    const limit = parsePositiveInt(q.limit);
    const list = await meetings.listPastMeetings(p.chapterId!, chapterForPast.timezone, limit);
    if (list.length === 0) return json(200, []);
    // A meeting's own topic is matched to the catalog by name (the same
    // way GET .../meetings/{date} does) for its picture - one catalog
    // read for the whole list.
    const catalog = list.some((m) => m.topic) ? await topicCatalog.listTopics() : [];
    const catalogImage = (name: string) =>
      catalog.find((e) => e.name.trim().toLowerCase() === name.trim().toLowerCase())?.imageUrl ??
      null;
    // Every meeting's reviews and the caller's RSVPs in one Query
    // (meetings/siblings.ts), not two reads per meeting.
    const { from, to } = dateRange(list.map((m) => m.date));
    const [siblings, leaders] = await Promise.all([
      meetings.listMeetingSiblingsInRange(p.chapterId!, from, to),
      meetings.listLeaderIds(p.chapterId!),
    ]);
    const withReviews = await Promise.all(
      list.map(async (m) => {
        // No topic of its own: the weekly topic that week instead, so
        // PastMeetingsPanel.tsx can title (and picture) every row.
        const weekly = m.topic
          ? undefined
          : await topics.getEffectiveTopic(
              p.chapterId!,
              topicWeekId(new Date(`${m.date}T00:00:00Z`)),
            );
        return {
          ...m,
          reviews: reviewsFor(siblings, m.date),
          // Only a member who RSVP'd can rate/review this meeting (see
          // POST .../review's matching check) - the caller's own web
          // client needs this to know whether to show that form at all.
          rsvped: Boolean(rsvpFor(siblings, leaders, p.chapterId!, m.date, userId)),
          weeklyTopic: weekly?.text ?? null,
          topicImageUrl: m.topic ? catalogImage(m.topic) : (weekly?.imageUrl ?? null),
        };
      }),
    );
    return json(200, withReviews);
  },

  "GET /chapters/{chapterId}/meetings/{date}": async ({ claims, userId, p }) => {
    // No requireMember - same fully-public tier as the upcoming-
    // meetings list and recurrence rule (infra/lib/constructs/api.ts's
    // publicRoutes) - a shared meeting link needs to work for a
    // signed-out recipient. Serves MeetingDetail.tsx, the single
    // meeting's own deep-linkable page.
    const meeting = await meetings.getMeetingOrVirtual(p.chapterId!, p.date!);
    if (!meeting) throw new HttpError(404, "Meeting not found");
    // A past meeting's reviews/attendance are member content, not part
    // of the "browse upcoming meetings" surface a signed-out visitor
    // gets - same 404 as not-found, rather than a distinguishable 403,
    // so this doesn't reveal whether a given past date exists either.
    // Only fetches the chapter (for its timezone) when it might
    // actually matter - the common signed-in case never needs it.
    if (!userId) {
      const chapterForVisibility = await chapters.getChapter(p.chapterId!);
      if (
        chapterForVisibility &&
        hasMeetingStarted(meeting.date, meeting.time, chapterForVisibility.timezone)
      ) {
        throw new HttpError(404, "Meeting not found");
      }
    }
    // Falls back to that week's effective weekly topic (global publish,
    // or the chapter's own override - topics/repo.ts's same precedence
    // TopicBanner already uses) when nobody's tagged this specific
    // meeting with its own topic - otherwise a virtual/not-yet-
    // materialized recurring occurrence, or one materialized before a
    // topic was set on it, shows "TBD" even the week its chapter's
    // Weekly Topic was published. Keyed off the meeting's own date, not
    // today, so this also works for a past meeting (looks up whatever
    // was live that week) and doesn't reach ahead for a meeting several
    // weeks out.
    const hasOwnTopic = meeting.materialized && Boolean(meeting.topic);
    let effectiveTopic = hasOwnTopic
      ? null
      : ((await topics.getEffectiveTopic(
          p.chapterId!,
          topicWeekId(new Date(`${p.date!}T00:00:00Z`)),
        )) ?? null);
    // Same redaction as GET .../topic - jumpOffQuestions is the one
    // field a fully anonymous caller doesn't get (infra/lib/
    // constructs/api.ts's publicRoutes).
    if (!userId && effectiveTopic) {
      effectiveTopic = { ...effectiveTopic, jumpOffQuestions: null };
    }
    // A meeting tagged with its own topic shows that topic's catalog
    // image/questions, matched by name - looked up here
    // rather than by the page fetching the whole catalog, which plain
    // Members can't (GET /topic-catalog). Same anonymous redaction.
    let topicDetail: {
      imageUrl: string | null;
      jumpOffQuestions: string | null;
    } | null = null;
    if (hasOwnTopic && meeting.materialized && meeting.topic) {
      const wanted = meeting.topic.trim().toLowerCase();
      const entry = (await topicCatalog.listTopics()).find(
        (t) => t.name.trim().toLowerCase() === wanted,
      );
      if (entry) {
        topicDetail = {
          imageUrl: entry.imageUrl,
          jumpOffQuestions: userId ? entry.jumpOffQuestions : null,
        };
      }
    }
    const rsvp = await meetings.getRsvp(p.chapterId!, p.date!, userId);
    const [chapterForState, ruleForState, venuesForMeeting] = await Promise.all([
      chapters.getChapter(p.chapterId!),
      meetings.getRecurrence(p.chapterId!),
      locations.listLocations(p.chapterId!),
    ]);
    const rsvpState = await attendance.rsvpStateFor(
      meeting,
      ruleForState,
      chapterForState?.timezone,
      userId,
    );
    // The post-meeting attendance photo (photoUrl, set via
    // MeetingReportForm after the meeting's over) is narrower than the
    // rest of this page: only this chapter's Admins/Leaders and
    // whoever RSVP'd to this specific meeting get to see it - everyone
    // else (a non-member, or a member who just didn't RSVP) falls back
    // to the hero image chain instead (MeetingDetail.tsx's heroImage).
    // Only looks up membership when it might actually change the
    // answer - most requests are either already privileged (rsvp'd/
    // Admin) or have no photo to redact in the first place.
    let canSeeAttendancePhoto = Boolean(rsvp) || isAdmin(claims);
    if (!canSeeAttendancePhoto && userId && meeting.materialized && meeting.photoUrl) {
      const viewerMembership = await membership.getMembership(p.chapterId!, userId);
      canSeeAttendancePhoto = viewerMembership?.role === "leader";
    }
    return json(200, {
      ...(userId ? meeting : hideMeetingLocation(meeting)),
      ...(meeting.materialized && meeting.photoUrl && !canSeeAttendancePhoto
        ? { photoUrl: null }
        : {}),
      ...rsvpState,
      rsvped: Boolean(rsvp),
      facilitating: Boolean(rsvp?.facilitator),
      declined: Boolean(userId && (await tracking.getDecline(p.chapterId!, p.date!, userId))),
      rsvpCount: await meetings.countRsvps(p.chapterId!, p.date!),
      locationName: userId ? locations.venueNameFor(venuesForMeeting, meeting.address) : null,
      reviews: await reviews.listReviewsForMeeting(p.chapterId!, p.date!),
      effectiveTopic,
      topicDetail,
    });
  },

  "DELETE /chapters/{chapterId}/meetings/{date}": async ({ claims, userId, p }) => {
    // Leader/Admin "cancel an upcoming meeting" - deliberately
    // narrower than /admin/meetings/delete (that one's Admin-only,
    // network-wide, and fine with removing past history; this one is
    // scoped to a single chapter's own Leaders/Admins and only ever
    // cancels something that hasn't happened yet). A soft cancel (see
    // Meeting.status), not a delete - meetings.cancelMeeting keeps the
    // item so a direct link (e.g. the notification this fires) still
    // resolves.
    await requireLeaderOrAdmin(claims, p.chapterId!, userId);
    const [meetingForCancel, chapterForCancel] = await Promise.all([
      meetings.getMeetingOrVirtual(p.chapterId!, p.date!),
      chapters.getChapter(p.chapterId!),
    ]);
    if (
      meetingForCancel &&
      chapterForCancel &&
      hasMeetingStarted(p.date!, meetingForCancel.time, chapterForCancel.timezone)
    ) {
      throw new HttpError(400, "Only an Admin can remove a past meeting, from /admin/meetings");
    }
    await toHttpError(() => cancelAndNotify(p.chapterId!, p.date!, userId), 400);
    return json(204, {});
  },

  "PUT /chapters/{chapterId}/meetings/{date}": async ({ event, claims, userId, p }) => {
    // Leader/Admin edit of an upcoming meeting (EditMeeting.tsx) - same
    // chapter-scoped, future-only tier as cancel above. Materializes a
    // still-virtual recurring occurrence if needed (ensureMeeting). A
    // new `date` moves it (meetings.moveMeeting); the other fields edit
    // it in place.
    await requireLeaderOrAdmin(claims, p.chapterId!, userId);
    const [meetingForEdit, chapterForEdit] = await Promise.all([
      meetings.getMeetingOrVirtual(p.chapterId!, p.date!),
      chapters.getChapter(p.chapterId!),
    ]);
    if (
      meetingForEdit &&
      chapterForEdit &&
      hasMeetingStarted(p.date!, meetingForEdit.time, chapterForEdit.timezone)
    ) {
      throw new HttpError(400, "Can't edit a past meeting");
    }

    const b = parseBody(event, meetingEditsSchema);
    // Special instructions are always editable on a single meeting
    // (EditMeeting.tsx) - the meetingInstructions flag only gates them
    // on the schedule/one-off forms.
    const edits: meetings.MeetingEdits = {};
    if (b.time !== undefined) edits.time = b.time;
    if (b.address !== undefined) edits.address = b.address;
    if (b.topic !== undefined) edits.topic = (b.topic ?? "").trim() || null;
    if (b.instructions !== undefined) edits.instructions = b.instructions || null;
    if (b.imageUrl !== undefined) edits.imageUrl = b.imageUrl || null;
    if (b.rsvpSettings !== undefined) {
      edits.rsvpSettings =
        b.rsvpSettings === null
          ? null
          : await toHttpError(async () => parseRsvpSettings(b.rsvpSettings), 400);
    }
    const newDate = b.date !== undefined && b.date !== p.date ? b.date : null;

    const meeting = await toHttpError(
      () =>
        newDate
          ? meetings.moveMeeting(p.chapterId!, p.date!, newDate, edits)
          : meetings.updateMeetingDetails(p.chapterId!, p.date!, edits),
      400,
    );
    if (newDate) await tracking.moveWaitlist(p.chapterId!, p.date!, newDate);
    await audit.record(
      userId,
      newDate ? "meeting.move" : "meeting.update",
      newDate ? `${p.chapterId}:${p.date}->${newDate}` : `${p.chapterId}:${p.date}`,
    );
    // The old date's link previews as canceled; the new one gets its own.
    const oldItem = newDate ? await meetings.getMeeting(p.chapterId!, p.date!) : undefined;
    await publishMeetingOgSnapshots(
      p.chapterId!,
      oldItem ? { ...oldItem, materialized: true } : undefined,
    );
    // Everyone who'd RSVP'd (their RSVPs moved with it) hears about it,
    // with a link to the meeting where it now is - except when nothing
    // that actually affects attending changed (e.g. a new picture
    // alone). A whitelist, not a blacklist of cosmetic fields: a new
    // MeetingEdits field added above defaults to *not* notifying until
    // it's deliberately added here, so forgetting to update this set
    // fails quiet (no spurious push/SMS) rather than failing loud.
    const NOTIFIABLE_EDIT_FIELDS: ReadonlySet<keyof meetings.MeetingEdits> = new Set([
      "time",
      "address",
      "topic",
      "instructions",
    ]);
    const notifiable =
      newDate ||
      Object.keys(edits).some((k) => NOTIFIABLE_EDIT_FIELDS.has(k as keyof meetings.MeetingEdits));
    if (!notifiable) return json(200, meeting);
    await notifyRsvpdMembers(meeting.chapterId, meeting.date, userId, (chapterName) => ({
      type: "meeting_changed",
      title: newDate
        ? `${chapterName}'s meeting on ${p.date} moved to ${newDate}`
        : `${chapterName}'s meeting on ${p.date} was updated`,
      body: `${meeting.date} at ${meeting.time} — ${meeting.address}`,
    }));
    return json(200, meeting);
  },

  "POST /chapters/{chapterId}/meetings/{date}/review": async ({
    event,
    claims,
    userId,
    userName,
    p,
  }) => {
    await requireMember(claims, p.chapterId!, userId);
    // A review is self-reported "I was there," so it needs some real
    // signal behind it - RSVP is the only per-member one that exists
    // (attendanceCount is a Leader-reported headcount for the whole
    // meeting, not per-member). Imperfect (RSVP is known unreliable -
    // SPEC.md's Meetings section - someone could RSVP and not show, or
    // attend without RSVPing), but the alternative is no gate at all.
    const rsvped = await meetings.getRsvp(p.chapterId!, p.date!, userId);
    if (!rsvped) {
      throw new HttpError(403, "Only members who RSVP'd can rate and review this meeting");
    }
    // One review per member per meeting, and it can't be edited after.
    if (await reviews.getReview(p.chapterId!, p.date!, userId)) {
      throw new HttpError(409, "You've already reviewed this meeting");
    }
    const { rating, comment } = parseBody(
      event,
      z.object({ rating: z.coerce.number().int().min(1).max(5), comment: text(2000).default("") }),
    );
    const review = await toHttpError(
      () =>
        reviews.submitReview(
          p.chapterId!,
          p.date!,
          userId,
          userName,
          rating as 1 | 2 | 3 | 4 | 5,
          comment,
        ),
      400,
    );
    await audit.recordActivity(userId, "meeting.review", `${p.chapterId}:${p.date}`);
    return json(200, review);
  },

  "POST /chapters/{chapterId}/meetings/{date}/review/dismiss": async ({ claims, userId, p }) => {
    // Home.tsx's "Dismiss" on a pending review - hides it from
    // GET /me/pending-reviews for good. Reviewing later from the
    // meeting's own page still works; this only stops the nudge.
    await requireMember(claims, p.chapterId!, userId);
    await reviews.dismissReview(p.chapterId!, p.date!, userId);
    return json(204, {});
  },

  "POST /chapters/{chapterId}/meetings": async ({ event, claims, userId, p }) => {
    await requireLeaderOrAdmin(claims, p.chapterId!, userId);
    const b = parseBody(event, newMeetingSchema);
    const instructionsAllowed = (await flags.getFlags()).meetingInstructions;
    const meeting = await toHttpError(
      () =>
        meetings.createManualMeeting(
          p.chapterId!,
          b.date,
          b.time,
          b.address,
          b.topic,
          instructionsAllowed ? b.instructions || null : null,
          b.rsvpSettings ? parseRsvpSettings(b.rsvpSettings) : null,
        ),
      400,
    );
    await audit.record(userId, "meeting.create", `${p.chapterId}:${meeting.date}`);
    await publishMeetingOgSnapshots(p.chapterId!);
    return json(201, meeting);
  },

  "POST /chapters/{chapterId}/meetings/{date}/rsvp": async ({ claims, userId, p }) => {
    if (!isAdmin(claims)) {
      const m = await membership.getMembership(p.chapterId!, userId);
      if (!m) throw new HttpError(403, "Join the chapter first");
    }
    // A past meeting can be viewed (reviewed, rated) but not joined -
    // the frontend already hides the Attend button once isPast, this
    // is the same check server-side so a direct call (or a race right
    // at the meeting's start) can't RSVP to one that's already begun.
    const [meetingForRsvp, chapterForRsvp] = await Promise.all([
      meetings.getMeetingOrVirtual(p.chapterId!, p.date!),
      chapters.getChapter(p.chapterId!),
    ]);
    if (
      meetingForRsvp &&
      chapterForRsvp &&
      hasMeetingStarted(p.date!, meetingForRsvp.time, chapterForRsvp.timezone)
    ) {
      throw new HttpError(400, "Can't RSVP to a past meeting");
    }
    // Spots, waitlist and the RSVP cutoff (RsvpSettings - all off by
    // default, in which case this is the plain RSVP it always was).
    const rsvpCtx = await attendance.meetingContext(p.chapterId!, p.date!);
    const existingRsvp = await meetings.getRsvp(p.chapterId!, p.date!, userId);
    let rsvpStatus: "going" | "waitlisted" = "going";
    if (!existingRsvp && rsvpCtx) {
      const { settings, meeting: m, timeZone } = rsvpCtx;
      if (rsvpsClosed(settings, m.date, m.time, timeZone)) {
        throw new HttpError(400, "RSVPs for this meeting are closed");
      }
      if (settings.capacity !== null) {
        const going = await meetings.listGoingMemberRsvps(p.chapterId!, p.date!);
        if (going.length >= settings.capacity) {
          if (!settings.waitlist) throw new HttpError(409, "This meeting is full");
          rsvpStatus = "waitlisted";
        }
      }
    }
    const now = new Date();
    if (rsvpStatus === "waitlisted") {
      if (!(await tracking.getWaitlistEntry(p.chapterId!, p.date!, userId))) {
        await tracking.joinWaitlist(p.chapterId!, p.date!, userId);
        await tracking.logRsvpEvent({
          chapterId: p.chapterId!,
          date: p.date!,
          userId,
          action: "waitlisted",
          at: now.toISOString(),
          hoursBefore: attendance.hoursBefore(rsvpCtx, now),
        });
        await audit.recordActivity(userId, "meeting.waitlist.join", `${p.chapterId}:${p.date}`);
      }
      await tracking.clearDecline(p.chapterId!, p.date!, userId);
      return json(200, { status: "waitlisted" });
    }
    await toHttpError(() => meetings.rsvp(p.chapterId!, p.date!, userId), 400);
    await tracking.clearDecline(p.chapterId!, p.date!, userId);
    if (!existingRsvp) {
      await tracking.logRsvpEvent({
        chapterId: p.chapterId!,
        date: p.date!,
        userId,
        action: "going",
        at: now.toISOString(),
        hoursBefore: attendance.hoursBefore(rsvpCtx, now),
      });
      await audit.recordActivity(userId, "meeting.rsvp", `${p.chapterId}:${p.date}`);
    }
    // The "is meeting this week - RSVP" reminder (jobs/send-meeting-
    // reminders.ts) is moot once they've RSVP'd - clear it from their
    // inbox. Same id the job wrote it under; a no-op if none was sent.
    await notifications.deleteNotification(userId, `meeting-reminder-${p.chapterId}-${p.date}`);
    await notifications.deleteNotification(userId, `meeting-today-${p.chapterId}-${p.date}`);
    return json(204, {});
  },

  "DELETE /chapters/{chapterId}/meetings/{date}/rsvp": async ({ userId, p, q }) => {
    // Withdraws whichever they have - a place on the waitlist, or the
    // RSVP itself - and logs it, so the cancellation (and how close to
    // the start it came) stays in their history.
    // ?notGoing=1 is RSVP "No": the same withdrawal, then their answer
    // is kept (tracking.decline) so Facilitators can tell "can't make
    // it" from "hasn't answered". A Facilitator always attends, so
    // theirs isn't kept.
    const notGoing = q.notGoing === "1";
    const recordNotGoing = async () => {
      if (!notGoing) return;
      if ((await meetings.getRsvp(p.chapterId!, p.date!, userId))?.facilitator) return;
      await tracking.decline(p.chapterId!, p.date!, userId);
    };
    const now = new Date();
    const cancelCtx = await attendance.meetingContext(p.chapterId!, p.date!);
    const before = attendance.hoursBefore(cancelCtx, now);
    if (await tracking.getWaitlistEntry(p.chapterId!, p.date!, userId)) {
      await tracking.leaveWaitlist(p.chapterId!, p.date!, userId);
      await tracking.logRsvpEvent({
        chapterId: p.chapterId!,
        date: p.date!,
        userId,
        action: "left_waitlist",
        at: now.toISOString(),
        hoursBefore: before,
      });
      await audit.recordActivity(userId, "meeting.waitlist.leave", `${p.chapterId}:${p.date}`);
      await recordNotGoing();
      return json(204, {});
    }
    const cancelled = await meetings.getRsvp(p.chapterId!, p.date!, userId);
    await meetings.cancelRsvp(p.chapterId!, p.date!, userId);
    if (cancelled) {
      await audit.recordActivity(userId, "meeting.rsvp.cancel", `${p.chapterId}:${p.date}`);
    }
    if (cancelled && !cancelled.facilitator) {
      await tracking.logRsvpEvent({
        chapterId: p.chapterId!,
        date: p.date!,
        userId,
        action: "cancelled",
        at: now.toISOString(),
        hoursBefore: before,
        late:
          before !== null && cancelCtx !== undefined && before < cancelCtx.settings.lateCancelHours,
      });
      if (cancelCtx) await attendance.fillOpenSpot(p.chapterId!, p.date!, cancelCtx);
    }
    await recordNotGoing();
    return json(204, {});
  },

  "GET /chapters/{chapterId}/meetings/{date}/rsvps": async ({ claims, userId, p }) => {
    await requireLeaderOrAdmin(claims, p.chapterId!, userId);
    const rsvps = await meetings.listRsvps(p.chapterId!, p.date!);
    const withNames = await Promise.all(
      rsvps.map(async (r) => ({
        ...r,
        // Membership.userName is denormalized at join time (and kept in
        // sync via syncProfileToMemberships) - same source ChatMessage's
        // sender name uses, so a Facilitator sees the same name here
        // they'd recognize from chat, not a raw Cognito sub.
        userName: (await membership.getMembership(p.chapterId!, r.userId))?.userName ?? "Member",
      })),
    );
    return json(200, withNames);
  },

  "PUT /chapters/{chapterId}/meetings/{date}/attendance": async ({ event, claims, userId, p }) => {
    await requireLeaderOrAdmin(claims, p.chapterId!, userId);
    const b = parseBody(
      event,
      z.object({
        attendanceCount: z.coerce.number().int().min(0).max(100_000),
        photoUrl: httpUrl.optional(),
      }),
    );
    const meeting = await toHttpError(
      () => meetings.reportAttendance(p.chapterId!, p.date!, b),
      400,
    );
    await audit.record(userId, "meeting.attendance.report", `${p.chapterId}:${p.date}`);
    return json(200, meeting);
  },

  "GET /chapters/{chapterId}/meetings/{date}/photo-upload-url": async ({
    claims,
    userId,
    p,
    q,
  }) => {
    await requireLeaderOrAdmin(claims, p.chapterId!, userId);
    const contentType = q.contentType === "image/png" ? "image/png" : "image/jpeg";
    const result = await createUploadUrl(`chapters/${p.chapterId}/meetings/${p.date}`, contentType);
    return json(200, result);
  },
};
