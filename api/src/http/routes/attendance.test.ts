import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("../../chapters/repo.js");
vi.mock("../../chapters/membership-repo.js");
vi.mock("../../chat/repo.js");
vi.mock("../../meetings/repo.js");
vi.mock("../../meetings/nearby.js");
vi.mock("../../meetings/reviews-repo.js");
vi.mock("../../meetings/rsvp-tracking.js");
vi.mock("../../locations/repo.js");
vi.mock("../../privacy/personal-data.js");
vi.mock("../../profile/repo.js");
vi.mock("../../admin/audit-repo.js");
vi.mock("../../admin/users-repo.js");
vi.mock("../../topics/repo.js");
vi.mock("../../topic-catalog/repo.js");
vi.mock("../../geocode/geocode.js");
vi.mock("../../flags/repo.js");
vi.mock("../../topic-suggestions/repo.js");
vi.mock("../../reports/repo.js");
vi.mock("../../notifications/repo.js");
vi.mock("../../push/devices-repo.js");
vi.mock("../../auth/rate-limit.js");

import * as chapters from "../../chapters/repo.js";
import * as membership from "../../chapters/membership-repo.js";
import * as meetings from "../../meetings/repo.js";
import * as tracking from "../../meetings/rsvp-tracking.js";
import * as notifications from "../../notifications/repo.js";
import { handler } from "../handler.js";
import { DEFAULT_RSVP_SETTINGS } from "../../meetings/rsvp-settings.js";
import {
  makeEvent,
  asMember,
  resetRouteMocks,
  membershipFixture,
  chapterFixture,
  noSiblings,
} from "./test-setup.js";

beforeEach(resetRouteMocks);

describe("spots, waitlist and RSVP history", () => {
  const pathParameters = { chapterId: "c1", date: "2026-10-17" };
  const meeting = {
    chapterId: "c1",
    date: "2026-10-17",
    time: "14:00",
    address: "1 Main St",
    source: "manual",
    materialized: true,
  };
  const withSettings = (settings: Record<string, unknown>) =>
    vi.mocked(meetings.getMeetingOrVirtual).mockResolvedValue({
      ...meeting,
      rsvpSettings: { ...DEFAULT_RSVP_SETTINGS, ...settings },
    } as never);

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-10-15T12:00:00Z"));
    vi.mocked(membership.getMembership).mockResolvedValue(membershipFixture({}));
    vi.mocked(chapters.getChapter).mockResolvedValue(chapterFixture());
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("logs a plain RSVP with how far ahead it was made", async () => {
    vi.mocked(meetings.getMeetingOrVirtual).mockResolvedValue(meeting as never);
    const res = await handler(
      makeEvent({
        routeKey: "POST /chapters/{chapterId}/meetings/{date}/rsvp",
        claims: asMember,
        pathParameters,
      }),
    );
    expect(res.statusCode).toBe(204);
    expect(meetings.rsvp).toHaveBeenCalledWith("c1", "2026-10-17", "member1");
    expect(tracking.logRsvpEvent).toHaveBeenCalledWith(
      expect.objectContaining({ action: "going", userId: "member1", hoursBefore: 50 }),
    );
  });

  it("refuses a full meeting with no waitlist", async () => {
    withSettings({ capacity: 2 });
    vi.mocked(meetings.listGoingMemberRsvps).mockResolvedValue([{}, {}] as never);
    const res = await handler(
      makeEvent({
        routeKey: "POST /chapters/{chapterId}/meetings/{date}/rsvp",
        claims: asMember,
        pathParameters,
      }),
    );
    expect(res.statusCode).toBe(409);
    expect(meetings.rsvp).not.toHaveBeenCalled();
  });

  it("puts a full meeting's new RSVP on the waitlist instead", async () => {
    withSettings({ capacity: 2, waitlist: true });
    vi.mocked(meetings.listGoingMemberRsvps).mockResolvedValue([{}, {}] as never);
    const res = await handler(
      makeEvent({
        routeKey: "POST /chapters/{chapterId}/meetings/{date}/rsvp",
        claims: asMember,
        pathParameters,
      }),
    );
    expect(res.statusCode).toBe(200);
    expect(JSON.parse(res.body ?? "{}")).toEqual({ status: "waitlisted" });
    expect(tracking.joinWaitlist).toHaveBeenCalledWith("c1", "2026-10-17", "member1");
    expect(meetings.rsvp).not.toHaveBeenCalled();
  });

  it("refuses new RSVPs once they've closed", async () => {
    withSettings({ closeHoursBefore: 72 });
    const res = await handler(
      makeEvent({
        routeKey: "POST /chapters/{chapterId}/meetings/{date}/rsvp",
        claims: asMember,
        pathParameters,
      }),
    );
    expect(res.statusCode).toBe(400);
    expect(meetings.rsvp).not.toHaveBeenCalled();
  });

  it("logs a cancel inside the late window as late, and hands the spot to the next in line", async () => {
    vi.setSystemTime(new Date("2026-10-16T22:00:00Z")); // 16h before
    withSettings({ capacity: 2, waitlist: true, autoPromote: true });
    vi.mocked(meetings.getRsvp).mockResolvedValue({ userId: "member1" } as never);
    vi.mocked(meetings.listGoingMemberRsvps).mockResolvedValue([{}] as never);
    vi.mocked(tracking.listWaitlist).mockResolvedValue([
      { chapterId: "c1", date: "2026-10-17", userId: "next1", joinedAt: "x" },
    ]);
    const res = await handler(
      makeEvent({
        routeKey: "DELETE /chapters/{chapterId}/meetings/{date}/rsvp",
        claims: asMember,
        pathParameters,
      }),
    );
    expect(res.statusCode).toBe(204);
    expect(tracking.logRsvpEvent).toHaveBeenCalledWith(
      expect.objectContaining({ action: "cancelled", late: true, hoursBefore: 16 }),
    );
    expect(meetings.rsvp).toHaveBeenCalledWith("c1", "2026-10-17", "next1");
    expect(tracking.leaveWaitlist).toHaveBeenCalledWith("c1", "2026-10-17", "next1");
    expect(notifications.createNotification).toHaveBeenCalledWith(
      expect.objectContaining({ userId: "next1", type: "waitlist_promoted" }),
    );
  });

  it("doesn't auto-promote once RSVPs have closed", async () => {
    vi.setSystemTime(new Date("2026-10-17T12:00:00Z"));
    withSettings({ capacity: 2, waitlist: true, autoPromote: true, closeHoursBefore: 4 });
    vi.mocked(meetings.getRsvp).mockResolvedValue({ userId: "member1" } as never);
    vi.mocked(meetings.listGoingMemberRsvps).mockResolvedValue([{}] as never);
    vi.mocked(tracking.listWaitlist).mockResolvedValue([
      { chapterId: "c1", date: "2026-10-17", userId: "next1", joinedAt: "x" },
    ]);
    await handler(
      makeEvent({
        routeKey: "DELETE /chapters/{chapterId}/meetings/{date}/rsvp",
        claims: asMember,
        pathParameters,
      }),
    );
    expect(meetings.rsvp).not.toHaveBeenCalled();
  });

  it("leaving the waitlist is not a cancellation", async () => {
    vi.mocked(meetings.getMeetingOrVirtual).mockResolvedValue(meeting as never);
    vi.mocked(tracking.getWaitlistEntry).mockResolvedValue({ userId: "member1" } as never);
    await handler(
      makeEvent({
        routeKey: "DELETE /chapters/{chapterId}/meetings/{date}/rsvp",
        claims: asMember,
        pathParameters,
      }),
    );
    expect(tracking.leaveWaitlist).toHaveBeenCalledWith("c1", "2026-10-17", "member1");
    expect(meetings.cancelRsvp).not.toHaveBeenCalled();
    expect(tracking.logRsvpEvent).toHaveBeenCalledWith(
      expect.objectContaining({ action: "left_waitlist" }),
    );
  });

  it("lets only a Facilitator give someone a waitlist spot", async () => {
    vi.mocked(meetings.getMeetingOrVirtual).mockResolvedValue(meeting as never);
    const route = "POST /chapters/{chapterId}/meetings/{date}/waitlist/{userId}/promote";
    const params = { ...pathParameters, userId: "w1" };
    const denied = await handler(
      makeEvent({ routeKey: route, claims: asMember, pathParameters: params }),
    );
    expect(denied.statusCode).toBe(403);

    vi.mocked(membership.getMembership).mockResolvedValue(membershipFixture({ role: "leader" }));
    vi.mocked(tracking.getWaitlistEntry).mockResolvedValue({ userId: "w1" } as never);
    const res = await handler(
      makeEvent({ routeKey: route, claims: asMember, pathParameters: params }),
    );
    expect(res.statusCode).toBe(204);
    expect(meetings.rsvp).toHaveBeenCalledWith("c1", "2026-10-17", "w1");
    expect(tracking.logRsvpEvent).toHaveBeenCalledWith(
      expect.objectContaining({ action: "promoted", userId: "w1", by: "member1" }),
    );
  });

  it("finishing check-in flags whoever wasn't ticked off and records the headcount", async () => {
    vi.mocked(membership.getMembership).mockResolvedValue(membershipFixture({ role: "leader" }));
    withSettings({ checkIn: true });
    vi.mocked(meetings.listGoingMemberRsvps).mockResolvedValue([
      { userId: "a" },
      { userId: "b" },
      { userId: "c" },
    ] as never);
    vi.mocked(tracking.listCheckIns).mockResolvedValue([
      { userId: "a", status: "here" },
      { userId: "walkin", status: "here" },
    ] as never);
    vi.mocked(tracking.setCheckIn).mockImplementation(
      async (chapterId, date, userId, status, by) => ({
        chapterId,
        date,
        userId,
        status,
        by,
        at: "now",
      }),
    );
    const res = await handler(
      makeEvent({
        routeKey: "POST /chapters/{chapterId}/meetings/{date}/check-in/finish",
        claims: asMember,
        pathParameters,
        body: { outcomes: { c: "excused" } },
      }),
    );
    expect(res.statusCode).toBe(200);
    expect(JSON.parse(res.body ?? "{}")).toEqual({ attendanceCount: 2, noShows: 1 });
    expect(tracking.setCheckIn).toHaveBeenCalledWith("c1", "2026-10-17", "b", "no_show", "member1");
    expect(tracking.setCheckIn).toHaveBeenCalledWith("c1", "2026-10-17", "c", "excused", "member1");
    expect(meetings.reportAttendance).toHaveBeenCalledWith("c1", "2026-10-17", {
      attendanceCount: 2,
    });
  });

  it("still takes check-in changes long after the meeting, even once finished", async () => {
    vi.setSystemTime(new Date("2027-03-01T12:00:00Z"));
    vi.mocked(membership.getMembership).mockResolvedValue(membershipFixture({ role: "leader" }));
    withSettings({ checkIn: true });
    vi.mocked(tracking.setCheckIn).mockResolvedValue({ at: "now" } as never);
    for (const here of [true, false]) {
      const res = await handler(
        makeEvent({
          routeKey: "PUT /chapters/{chapterId}/meetings/{date}/check-in/{userId}",
          claims: asMember,
          pathParameters: { ...pathParameters, userId: "a" },
          body: { here },
        }),
      );
      expect(res.statusCode).toBe(204);
    }
    expect(tracking.setCheckIn).toHaveBeenCalledWith("c1", "2026-10-17", "a", "here", "member1");
    expect(tracking.removeCheckIn).toHaveBeenCalledWith("c1", "2026-10-17", "a");
  });

  it("allows check-in on a started meeting that never turned it on", async () => {
    vi.setSystemTime(new Date("2027-03-01T12:00:00Z"));
    vi.mocked(membership.getMembership).mockResolvedValue(membershipFixture({ role: "leader" }));
    withSettings({ checkIn: false });
    vi.mocked(tracking.setCheckIn).mockResolvedValue({ at: "now" } as never);
    vi.mocked(meetings.listGoingMemberRsvps).mockResolvedValue([]);
    vi.mocked(tracking.listCheckIns).mockResolvedValue([]);
    const put = await handler(
      makeEvent({
        routeKey: "PUT /chapters/{chapterId}/meetings/{date}/check-in/{userId}",
        claims: asMember,
        pathParameters: { ...pathParameters, userId: "a" },
        body: { here: true },
      }),
    );
    expect(put.statusCode).toBe(204);
    const finish = await handler(
      makeEvent({
        routeKey: "POST /chapters/{chapterId}/meetings/{date}/check-in/finish",
        claims: asMember,
        pathParameters,
        body: { outcomes: {} },
      }),
    );
    expect(finish.statusCode).toBe(200);
  });

  it("refuses check-in ahead of a meeting that hasn't turned it on", async () => {
    vi.mocked(membership.getMembership).mockResolvedValue(membershipFixture({ role: "leader" }));
    vi.mocked(meetings.getMeetingOrVirtual).mockResolvedValue(meeting as never);
    const res = await handler(
      makeEvent({
        routeKey: "PUT /chapters/{chapterId}/meetings/{date}/check-in/{userId}",
        claims: asMember,
        pathParameters: { ...pathParameters, userId: "a" },
        body: { here: true },
      }),
    );
    expect(res.statusCode).toBe(400);
    expect(tracking.setCheckIn).not.toHaveBeenCalled();
  });

  it("keeps the RSVP report and member history Facilitator-only", async () => {
    for (const routeKey of [
      "GET /chapters/{chapterId}/rsvp-report",
      "GET /chapters/{chapterId}/rsvp-export",
      "GET /chapters/{chapterId}/members/{userId}/rsvp-history",
      "GET /chapters/{chapterId}/meetings/{date}/rsvp-queue",
    ]) {
      const res = await handler(
        makeEvent({
          routeKey,
          claims: asMember,
          pathParameters: { ...pathParameters, userId: "x" },
        }),
      );
      expect(res.statusCode).toBe(403);
    }
  });

  it("builds the report from the log, worst record first", async () => {
    vi.mocked(membership.getMembership).mockResolvedValue(membershipFixture({ role: "leader" }));
    vi.mocked(meetings.listPastMeetings).mockResolvedValue([
      { date: "2026-10-10", time: "14:00" },
      { date: "2026-10-03", time: "14:00" },
    ] as never);
    vi.mocked(meetings.listGoingMemberRsvps).mockImplementation(async (_c, date) =>
      date === "2026-10-10" ? ([{ userId: "good" }] as never) : ([] as never),
    );
    vi.mocked(tracking.listCheckIns).mockResolvedValue([]);
    vi.mocked(membership.listMembers).mockResolvedValue([
      membershipFixture({ userId: "good", userName: "Good" }),
      membershipFixture({ userId: "hog", userName: "Hog" }),
    ]);
    vi.mocked(tracking.listRsvpLog).mockResolvedValue([
      {
        chapterId: "c1",
        date: "2026-10-03",
        userId: "hog",
        action: "going",
        at: "1",
        hoursBefore: 300,
      },
      {
        chapterId: "c1",
        date: "2026-10-03",
        userId: "hog",
        action: "cancelled",
        at: "2",
        hoursBefore: 16,
        late: true,
      },
    ]);
    const res = await handler(
      makeEvent({
        routeKey: "GET /chapters/{chapterId}/rsvp-report",
        claims: asMember,
        pathParameters,
      }),
    );
    const report = JSON.parse(res.body ?? "{}");
    expect(report.meetings.map((m: { date: string }) => m.date)).toEqual([
      "2026-10-03",
      "2026-10-10",
    ]);
    expect(report.members.map((m: { userName: string }) => m.userName)).toEqual(["Hog", "Good"]);
    expect(report.members[0].outcomes).toEqual(["late_cancel", "none"]);
    expect(report.members[1].outcomes).toEqual(["none", "rsvped"]);
  });

  it("validates a meeting's settings on edit and never notifies RSVPs about them", async () => {
    vi.mocked(membership.getMembership).mockResolvedValue(membershipFixture({ role: "leader" }));
    vi.mocked(meetings.getMeetingOrVirtual).mockResolvedValue(meeting as never);
    vi.mocked(meetings.updateMeetingDetails).mockResolvedValue(meeting as never);
    const route = "PUT /chapters/{chapterId}/meetings/{date}";
    const bad = await handler(
      makeEvent({
        routeKey: route,
        claims: asMember,
        pathParameters,
        body: { rsvpSettings: { capacity: -1 } },
      }),
    );
    expect(bad.statusCode).toBe(400);
    const ok = await handler(
      makeEvent({
        routeKey: route,
        claims: asMember,
        pathParameters,
        body: { rsvpSettings: { capacity: 30, checkIn: true } },
      }),
    );
    expect(ok.statusCode).toBe(200);
    expect(meetings.updateMeetingDetails).toHaveBeenCalledWith(
      "c1",
      "2026-10-17",
      expect.objectContaining({
        rsvpSettings: expect.objectContaining({ capacity: 30, checkIn: true }),
      }),
    );
    expect(notifications.createNotification).not.toHaveBeenCalled();
  });
  describe("a Facilitator managing the RSVP list", () => {
    const remove = "DELETE /chapters/{chapterId}/meetings/{date}/rsvps/{userId}";
    const toWaitlist = "POST /chapters/{chapterId}/meetings/{date}/rsvps/{userId}/waitlist";
    const params = { ...pathParameters, userId: "u2" };
    const going = { chapterId: "c1", date: "2026-10-17", userId: "u2", rsvpAt: "x" };
    const asFacilitator = () =>
      vi.mocked(membership.getMembership).mockResolvedValue(membershipFixture({ role: "leader" }));

    it("refuses a plain Member", async () => {
      vi.mocked(meetings.getMeetingOrVirtual).mockResolvedValue(meeting as never);
      for (const routeKey of [remove, toWaitlist]) {
        const res = await handler(
          makeEvent({ routeKey, claims: asMember, pathParameters: params }),
        );
        expect(res.statusCode).toBe(403);
      }
      expect(meetings.cancelRsvp).not.toHaveBeenCalled();
    });

    it("removes an RSVP, tells the member, and doesn't log it as their cancellation", async () => {
      asFacilitator();
      vi.mocked(meetings.getMeetingOrVirtual).mockResolvedValue(meeting as never);
      vi.mocked(meetings.getRsvp).mockResolvedValue(going);

      const res = await handler(
        makeEvent({ routeKey: remove, claims: asMember, pathParameters: params }),
      );

      expect(res.statusCode).toBe(200);
      expect(JSON.parse(res.body ?? "{}")).toEqual({ removedDates: ["2026-10-17"] });
      expect(meetings.cancelRsvp).toHaveBeenCalledWith("c1", "2026-10-17", "u2");
      expect(tracking.logRsvpEvent).toHaveBeenCalledWith(
        expect.objectContaining({ action: "removed", userId: "u2", by: "member1" }),
      );
      expect(notifications.createNotification).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: "u2",
          type: "rsvp_removed",
          link: "/chapters/c1/meetings/2026-10-17",
        }),
      );
    });

    it("removes someone from the waitlist", async () => {
      asFacilitator();
      vi.mocked(meetings.getMeetingOrVirtual).mockResolvedValue(meeting as never);
      vi.mocked(tracking.getWaitlistEntry).mockResolvedValue({ userId: "u2" } as never);

      const res = await handler(
        makeEvent({ routeKey: remove, claims: asMember, pathParameters: params }),
      );

      expect(res.statusCode).toBe(200);
      expect(tracking.leaveWaitlist).toHaveBeenCalledWith("c1", "2026-10-17", "u2");
      expect(meetings.cancelRsvp).not.toHaveBeenCalled();
      expect(notifications.createNotification).toHaveBeenCalledWith(
        expect.objectContaining({ userId: "u2", type: "rsvp_removed" }),
      );
    });

    it("hands the freed spot to the next in line when auto-promotion is on", async () => {
      asFacilitator();
      withSettings({ capacity: 2, waitlist: true, autoPromote: true });
      vi.mocked(meetings.getRsvp).mockResolvedValue(going);
      vi.mocked(meetings.listGoingMemberRsvps).mockResolvedValue([{}] as never);
      vi.mocked(tracking.listWaitlist).mockResolvedValue([
        { chapterId: "c1", date: "2026-10-17", userId: "next1", joinedAt: "x" },
      ]);

      await handler(makeEvent({ routeKey: remove, claims: asMember, pathParameters: params }));

      expect(meetings.rsvp).toHaveBeenCalledWith("c1", "2026-10-17", "next1");
    });

    it("with ?upcoming=1 also takes them off the group's other upcoming meetings", async () => {
      asFacilitator();
      vi.mocked(meetings.getMeetingOrVirtual).mockImplementation(
        async (_c, date) => ({ ...meeting, date }) as never,
      );
      vi.mocked(meetings.getRsvp).mockResolvedValue(going);
      vi.mocked(meetings.listMeetingSiblingsInRange).mockResolvedValue({
        ...noSiblings(),
        rsvps: [
          { ...going, date: "2026-10-24" },
          { ...going, date: "2026-10-31", userId: "someone-else" },
        ],
        waitlist: [{ chapterId: "c1", date: "2026-11-07", userId: "u2", joinedAt: "x" }],
      });

      const res = await handler(
        makeEvent({
          routeKey: remove,
          claims: asMember,
          pathParameters: params,
          queryStringParameters: { upcoming: "1" },
        }),
      );

      expect(JSON.parse(res.body ?? "{}")).toEqual({
        removedDates: ["2026-10-17", "2026-10-24", "2026-11-07"],
      });
      expect(meetings.cancelRsvp).not.toHaveBeenCalledWith("c1", "2026-10-31", expect.anything());
      // One message for all of it, pointing at the group's meetings.
      expect(notifications.createNotification).toHaveBeenCalledTimes(1);
      expect(notifications.createNotification).toHaveBeenCalledWith(
        expect.objectContaining({ type: "rsvp_removed", link: "/chapters/c1/meetings" }),
      );
    });

    it("answers 404 for someone who isn't on the list, and never removes a Facilitator", async () => {
      asFacilitator();
      vi.mocked(meetings.getMeetingOrVirtual).mockResolvedValue(meeting as never);
      const missing = await handler(
        makeEvent({ routeKey: remove, claims: asMember, pathParameters: params }),
      );
      expect(missing.statusCode).toBe(404);

      vi.mocked(meetings.getRsvp).mockResolvedValue({ ...going, facilitator: true });
      const facilitator = await handler(
        makeEvent({ routeKey: remove, claims: asMember, pathParameters: params }),
      );
      expect(facilitator.statusCode).toBe(404);
      expect(meetings.cancelRsvp).not.toHaveBeenCalled();
      expect(notifications.createNotification).not.toHaveBeenCalled();
    });

    it("leaves a meeting that has already started alone", async () => {
      vi.setSystemTime(new Date("2026-10-17T15:00:00Z"));
      asFacilitator();
      withSettings({ capacity: 2, waitlist: true });
      vi.mocked(meetings.getRsvp).mockResolvedValue(going);
      for (const routeKey of [remove, toWaitlist]) {
        const res = await handler(
          makeEvent({ routeKey, claims: asMember, pathParameters: params }),
        );
        expect(res.statusCode).toBe(400);
      }
      expect(meetings.cancelRsvp).not.toHaveBeenCalled();
    });

    it("moves someone going to the back of the waitlist and tells them", async () => {
      asFacilitator();
      withSettings({ capacity: 2, waitlist: true });
      vi.mocked(meetings.getRsvp).mockResolvedValue(going);

      const res = await handler(
        makeEvent({ routeKey: toWaitlist, claims: asMember, pathParameters: params }),
      );

      expect(res.statusCode).toBe(204);
      expect(meetings.cancelRsvp).toHaveBeenCalledWith("c1", "2026-10-17", "u2");
      expect(tracking.joinWaitlist).toHaveBeenCalledWith("c1", "2026-10-17", "u2");
      expect(tracking.logRsvpEvent).toHaveBeenCalledWith(
        expect.objectContaining({ action: "moved_to_waitlist", userId: "u2", by: "member1" }),
      );
      expect(notifications.createNotification).toHaveBeenCalledWith(
        expect.objectContaining({ userId: "u2", type: "rsvp_waitlisted" }),
      );
    });

    it("doesn't hand the spot straight back to the person it just moved", async () => {
      asFacilitator();
      withSettings({ capacity: 2, waitlist: true, autoPromote: true });
      vi.mocked(meetings.getRsvp).mockResolvedValue(going);
      vi.mocked(meetings.listGoingMemberRsvps).mockResolvedValue([{}] as never);
      vi.mocked(tracking.listWaitlist).mockResolvedValue([
        { chapterId: "c1", date: "2026-10-17", userId: "u2", joinedAt: "x" },
      ]);

      await handler(makeEvent({ routeKey: toWaitlist, claims: asMember, pathParameters: params }));

      expect(meetings.rsvp).not.toHaveBeenCalled();
    });

    it("only moves to a waitlist the meeting actually has", async () => {
      asFacilitator();
      withSettings({ capacity: 2 });
      vi.mocked(meetings.getRsvp).mockResolvedValue(going);

      const res = await handler(
        makeEvent({ routeKey: toWaitlist, claims: asMember, pathParameters: params }),
      );

      expect(res.statusCode).toBe(400);
      expect(meetings.cancelRsvp).not.toHaveBeenCalled();
    });
  });
});
