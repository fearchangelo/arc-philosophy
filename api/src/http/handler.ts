import type {
  APIGatewayProxyEventV2WithJWTAuthorizer,
  APIGatewayProxyStructuredResultV2,
} from "aws-lambda";
import { displayNameOf, pictureOf, signInMethodOf, userIdOf } from "../lib/authz.js";
import { clientPlatformOf, type ClientPlatform } from "../lib/client-platform.js";
import * as profile from "../profile/repo.js";
import * as audit from "../admin/audit-repo.js";
import * as users from "../admin/users-repo.js";
import { checkRateLimit } from "../auth/rate-limit.js";
import { optionalClaims } from "./optional-claims.js";
import { HttpError, json } from "./respond.js";
import { routes as adminRoutes } from "./routes/admin.js";
import { routes as attendanceRoutes } from "./routes/attendance.js";
import { routes as chapterRoutes } from "./routes/chapters.js";
import { routes as chatRoutes } from "./routes/chat.js";
import { routes as inboxRoutes } from "./routes/inbox.js";
import { routes as meRoutes } from "./routes/me.js";
import { routes as meetingRoutes } from "./routes/meetings.js";
import { routes as topicRoutes } from "./routes/topics.js";
import type { RouteTable } from "./routes/common.js";

// Routed by `event.routeKey` (each route below is registered against this
// same Lambda in infra/lib/constructs/api.ts - see that file for the exact
// method+path list). One handler, not one Lambda per route, mirroring
// arc-personal-assistant/core/src/crud/handler.ts's approach.

// Prefers an explicit profile (Profile.tsx) over the JWT claims' derived
// identity (Google given/family name + picture, or "Member"/no photo for
// phone/OTP accounts - see authz.ts's displayNameOf/pictureOf). One extra
// GetItem per request, unconditionally - cheap on DynamoDB on-demand, and
// simpler than threading a second, route-specific lookup through every
// place userName/profilePictureUrl is already used (chat, membership,
// reviews).
async function resolveIdentity(
  claims: Record<string, unknown>,
  userId: string,
  platform: ClientPlatform,
): Promise<{ userName: string; profilePictureUrl: string | null; suspended: boolean }> {
  // An anonymous caller (publicRoutes, signed out) has no profile to look
  // up - skip the GetItem rather than reading a USER# key with no id.
  if (!userId) {
    return {
      userName: displayNameOf(claims),
      profilePictureUrl: pictureOf(claims),
      suspended: false,
    };
  }
  const saved = await profile.getProfile(userId);
  if (!saved?.firstSeenAt) await noteSignUp(claims, userId, platform);
  try {
    await profile.touchLastActive(userId, saved);
  } catch {
    // Best effort - only feeds the "active/inactive members" audiences.
  }
  return {
    userName: saved?.displayName || displayNameOf(claims),
    profilePictureUrl: saved?.profilePictureUrl ?? pictureOf(claims),
    suspended: Boolean(saved?.suspendedAt),
  };
}

// All a suspended account (UserProfile.suspendedAt) can still do: see and
// edit its own profile, download or delete its data, and unregister a
// phone on sign-out. Every other route - groups, meetings, chat, inbox,
// notifications, the public browse routes too - answers 403 with
// code "suspended", which the web app turns into its suspended screen
// (web/src/lib/suspension.ts).
export const SUSPENDED_ALLOWED: ReadonlySet<string> = new Set([
  "GET /me/profile",
  "PUT /me/profile",
  "GET /me/profile/photo-upload-url",
  "GET /me/data-export",
  "DELETE /me/account",
  "DELETE /me/devices",
]);

// An account this new on its first API call is a sign-up - Google, email
// and phone accounts are all created by Cognito moments before the app's
// first request. Older accounts (created before firstSeenAt existed) just
// get stamped, so they don't show up as sign-ups the day this shipped.
const SIGNUP_WINDOW_MS = 24 * 60 * 60 * 1000;

async function noteSignUp(
  claims: Record<string, unknown>,
  userId: string,
  platform: ClientPlatform,
): Promise<void> {
  if (!(await profile.markFirstSeen(userId))) return;
  const createdAt = await users.getUserCreatedAt(userId);
  if (createdAt && Date.now() - createdAt.getTime() < SIGNUP_WINDOW_MS) {
    await profile.setSignUpPlatform(userId, platform);
    await audit.recordActivity(userId, "user.signup", `${signInMethodOf(claims)}:${platform}`);
  }
}

// A generous per-IP ceiling for the small set of GET routes that have no
// Cognito authorizer at all (infra/lib/constructs/api.ts's publicRoutes) -
// loading one group page alone fires several of these (chapter,
// recurrence, meetings, topic, feature-flags), so this needs real
// headroom for a genuine visitor browsing a few pages, while still
// catching a scraper/bot sweeping the whole directory. Reuses the same
// sliding-window limiter as phone sign-in (auth/rate-limit.ts), just
// keyed by IP instead of phone number - the only signal available for a
// caller with no account yet.
const PUBLIC_BROWSE_RATE_LIMIT = 300;

// Every route, keyed by API Gateway's routeKey ("GET /chapters/{chapterId}")
// - one module per domain, merged here. A key defined twice would be a
// silent override, so that's refused at module load.
const ROUTES: RouteTable = {};
for (const table of [
  chapterRoutes,
  chatRoutes,
  meetingRoutes,
  attendanceRoutes,
  meRoutes,
  inboxRoutes,
  topicRoutes,
  adminRoutes,
]) {
  for (const [key, fn] of Object.entries(table)) {
    if (ROUTES[key]) throw new Error(`Route registered twice: ${key}`);
    ROUTES[key] = fn;
  }
}

export async function handler(
  event: APIGatewayProxyEventV2WithJWTAuthorizer,
): Promise<APIGatewayProxyStructuredResultV2> {
  const claims = await optionalClaims(event);
  const userId = userIdOf(claims);

  // The only way this Lambda ever sees an empty userId now is a request
  // that reached one of publicRoutes genuinely signed out - optionalClaims
  // already recovers real claims for a signed-in caller hitting one of
  // those routes with a valid Bearer token, even though API Gateway itself
  // never attaches an authorizer to them (every other route still has the
  // authorizer attached, which rejects an unauthenticated caller before it
  // gets here) - so this is a complete gate for genuinely anonymous
  // traffic, not a route-by-route check.
  if (!userId) {
    const sourceIp = event.requestContext.http.sourceIp;
    const allowed = await checkRateLimit(`public-browse:${sourceIp}`, PUBLIC_BROWSE_RATE_LIMIT);
    if (!allowed) {
      return json(429, { error: "Too many requests - please try again shortly" });
    }
  }

  const route = ROUTES[event.routeKey];
  if (!route) return json(404, { error: "Not found" });

  try {
    const {
      userName,
      profilePictureUrl: myProfilePictureUrl,
      suspended,
    } = await resolveIdentity(claims, userId, clientPlatformOf(event.headers));
    if (suspended && !SUSPENDED_ALLOWED.has(event.routeKey)) {
      return json(403, { error: "Your account is suspended", code: "suspended" });
    }
    return await route({
      event,
      claims,
      userId,
      userName,
      myProfilePictureUrl,
      p: event.pathParameters ?? {},
      q: event.queryStringParameters ?? {},
    });
  } catch (err) {
    if (err instanceof HttpError) return json(err.statusCode, { error: err.message });
    console.error(err);
    return json(500, { error: "Internal error" });
  }
}
