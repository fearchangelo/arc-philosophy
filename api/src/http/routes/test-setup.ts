// Shared by every route test (routes/*.test.ts and ../handler.test.ts):
// the fake API Gateway event, the claims fixtures and the mock reset each
// test starts from. The repo modules themselves are mocked by each test
// file's own vi.mock() calls (those have to sit in the test file).

import { vi } from "vitest";
import type { APIGatewayProxyEventV2WithJWTAuthorizer } from "aws-lambda";
import * as flags from "../../flags/repo.js";
import * as notifications from "../../notifications/repo.js";
import { checkRateLimit } from "../../auth/rate-limit.js";
import { DEFAULT_RSVP_SETTINGS } from "../../meetings/rsvp-settings.js";
import type { Chapter, FeatureFlags, Membership } from "../../types.js";
import type { MeetingSiblings } from "../../meetings/repo.js";

export function makeEvent(opts: {
  routeKey: string;
  claims?: Record<string, unknown>;
  pathParameters?: Record<string, string>;
  queryStringParameters?: Record<string, string>;
  body?: unknown;
}): APIGatewayProxyEventV2WithJWTAuthorizer {
  return {
    routeKey: opts.routeKey,
    pathParameters: opts.pathParameters,
    queryStringParameters: opts.queryStringParameters,
    body: opts.body ? JSON.stringify(opts.body) : undefined,
    requestContext: {
      authorizer: { jwt: { claims: opts.claims ?? { sub: "u1" }, scopes: null } },
      http: { sourceIp: "203.0.113.1" },
    },
  } as unknown as APIGatewayProxyEventV2WithJWTAuthorizer;
}

// What every meeting gets when nobody's turned on spots/waitlist/check-in.
export const DEFAULT_RSVP_STATE = {
  rsvpSettings: DEFAULT_RSVP_SETTINGS,
  spotsLeft: null,
  waitlistCount: 0,
  waitlistPosition: null,
  rsvpsClosed: false,
};

export const asAdmin = { sub: "admin1", "cognito:groups": ["Admins"] };
export const asMember = { sub: "member1" };

export const ALL_FLAGS_OFF: FeatureFlags = {
  donations: false,
  topicSuggestions: false,
  meetingInstructions: false,
  banishment: false,
  reporting: false,
};

// Every test file registers this as its beforeEach.
export function resetRouteMocks(): void {
  // resetAllMocks (not clearAllMocks) so a mockResolvedValue/mockRejectedValue
  // set in one test can't leak its implementation into the next.
  vi.resetAllMocks();
  // Every backlog feature (docs/BACKLOG.md) defaults to off - tests for a
  // specific flag-gated route override this with their own
  // mockResolvedValue, everything else just needs a real object back so
  // requireFeature/flag reads don't blow up on `undefined`.
  vi.mocked(flags.getFlags).mockResolvedValue(ALL_FLAGS_OFF);
  vi.mocked(notifications.createNotification).mockResolvedValue(null);
  // Only exercised by an anonymous request (empty claims) - see the
  // public-route tests below that override this to prove the 429 path.
  vi.mocked(checkRateLimit).mockResolvedValue(true);
}

export function membershipFixture(overrides: Partial<Membership>): Membership {
  return {
    chapterId: "c1",
    userId: "member1",
    role: "member" as const,
    mutedByLeader: false,
    selfMuted: false,
    joinedAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

// listUpcomingMeetings/listPastMeetings/listPendingReports all need the
// chapter's real timezone now (hasMeetingStarted) - the denormalized
// ChapterSummary from listChapters doesn't carry it, so every route that
// decides past/upcoming fetches the real Chapter. UTC here keeps a
// fixture meeting's stored date/time comparable to a test's own `now`
// without extra offset arithmetic, unless a test is specifically about
// timezone correctness.
export function chapterFixture(overrides: Partial<Chapter> = {}): Chapter {
  return {
    id: "c1",
    name: "Vancouver",
    city: "Vancouver",
    stateProvince: null,
    country: "Canada",
    language: "en",
    timezone: "UTC",
    logoUrl: null,
    groupPhotoUrl: null,
    lat: 0,
    lng: 0,
    mode: "open",
    createdAt: "2026-01-01T00:00:00.000Z",
    memberCount: 1,
    status: "active",
    defaultMeetingAddress: null,
    meetingInstructions: null,
    description: null,
    donationUrl: null,
    ...overrides,
  };
}

/** An empty listMeetingSiblingsInRange() result to spread fixtures into. */
export function noSiblings(): MeetingSiblings {
  return { rsvps: [], declines: [], waitlist: [], reviews: [], dismissedReviews: [] };
}
