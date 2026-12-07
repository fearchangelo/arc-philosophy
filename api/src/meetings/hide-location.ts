// Where a group meets is for signed-in users only: a signed-out visitor
// browsing a group or meeting page (infra/lib/constructs/api.ts's
// publicRoutes) gets everything else, but the address, the venue's name
// and the notes that go with them ("Ring unit 4B") come back empty. The
// web app shows "Log in to view the location" in their place
// (MeetingCard.tsx) - an empty address is how it knows.

/** A meeting, recurrence or nearby-meeting row without its location. */
export function hideMeetingLocation<
  T extends { address: string; instructions?: string | null; locationName?: string | null },
>(meeting: T): T {
  return {
    ...meeting,
    address: "",
    ...("instructions" in meeting ? { instructions: null } : {}),
    ...("locationName" in meeting ? { locationName: null } : {}),
  };
}

/** A group's default meeting place and its notes. */
export function hideChapterLocation<
  T extends {
    defaultMeetingAddress: string | null;
    meetingInstructions: string | null;
    defaultMeetingLocationName?: string | null;
  },
>(chapter: T): T {
  return {
    ...chapter,
    defaultMeetingAddress: null,
    meetingInstructions: null,
    ...("defaultMeetingLocationName" in chapter ? { defaultMeetingLocationName: null } : {}),
  };
}
