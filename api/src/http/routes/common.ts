// What every route module shares: the per-request context the handler
// builds (handler.ts), the authorization guards, and the small helpers
// that turn a caller's mistake into a 4xx. Route tables live in the
// sibling modules (chapters.ts, meetings.ts, ...), one per domain, each
// keyed by API Gateway's routeKey - see infra/lib/constructs/api.ts for
// the registered method+path list.

import type {
  APIGatewayProxyEventV2WithJWTAuthorizer,
  APIGatewayProxyStructuredResultV2,
} from "aws-lambda";
import type { z } from "zod";
import { isAdmin } from "../../lib/authz.js";
import * as chapters from "../../chapters/repo.js";
import * as membership from "../../chapters/membership-repo.js";
import * as meetings from "../../meetings/repo.js";
import * as audit from "../../admin/audit-repo.js";
import * as flags from "../../flags/repo.js";
import * as notifications from "../../notifications/repo.js";
import { publishMeetingOgSnapshots } from "../../meetings/og-snapshot.js";
import { HttpError } from "../respond.js";
import { type FeatureFlagKey, type SenderRole } from "../../types.js";

export interface RouteContext {
  event: APIGatewayProxyEventV2WithJWTAuthorizer;
  /** The verified JWT claims - {} for an anonymous caller on a public route. */
  claims: Record<string, unknown>;
  /** Cognito sub, "" when anonymous. */
  userId: string;
  /** Display name (profile first, then the claims). */
  userName: string;
  myProfilePictureUrl: string | null;
  /** Path parameters. */
  p: Record<string, string | undefined>;
  /** Query-string parameters. */
  q: Record<string, string | undefined>;
}

export type RouteHandler = (ctx: RouteContext) => Promise<APIGatewayProxyStructuredResultV2>;
export type RouteTable = Record<string, RouteHandler>;

// A body that isn't JSON (or isn't a JSON object) is the caller's
// mistake - 400, not the generic 500 an uncaught JSON.parse throw became.
export function body(event: APIGatewayProxyEventV2WithJWTAuthorizer): Record<string, unknown> {
  if (!event.body) return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(event.body);
  } catch {
    throw new HttpError(400, "Request body must be valid JSON");
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new HttpError(400, "Request body must be a JSON object");
  }
  return parsed as Record<string, unknown>;
}

// The body, checked against the route's schema (routes/validate.ts has the
// shared field types). The first problem is reported as "field: reason",
// a 400 like every other caller mistake.
export function parseBody<S extends z.ZodType>(
  event: APIGatewayProxyEventV2WithJWTAuthorizer,
  schema: S,
): z.output<S> {
  const result = schema.safeParse(body(event));
  if (result.success) return result.data;
  const issue = result.error.issues[0];
  const where = issue?.path.length ? issue.path.map(String).join(".") : "body";
  throw new HttpError(400, `${where}: ${issue?.message ?? "is invalid"}`);
}

// Repo functions throw plain Errors for expected validation failures (not
// found, not a member, etc. - see e.g. chapters/repo.ts's updateChapter or
// membership-repo.ts's setRole/setMutedByLeader). Callers that don't wrap
// these fall through to the generic 500 handler at the bottom of `handler`,
// which is wrong for a client-correctable error - this centralizes the
// "expected repo Error -> 4xx" conversion so every route does it the same
// way instead of ad hoc try/catch with a copy-pasted message.
export async function toHttpError<T>(fn: () => Promise<T>, statusCode: number): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof HttpError) throw err;
    throw new HttpError(statusCode, err instanceof Error ? err.message : "Request failed");
  }
}

// `q.limit` is the query-string value "0" for `?limit=0`, which is
// truthy as a string - parse-then-validate instead of testing the string
// itself, since DynamoDB's Limit must be a positive integer (Limit: 0
// throws a ValidationException, surfacing as an opaque 500).
export function parsePositiveInt(value: string | undefined): number | undefined {
  if (value === undefined) return undefined;
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : undefined;
}

export function requireAdmin(claims: Record<string, unknown>): void {
  if (!isAdmin(claims)) throw new HttpError(403, "Admin only");
}

// Defense in depth for every backlog feature (docs/BACKLOG.md) built
// behind a flag - AdminFeatureFlags.tsx hides the UI for a disabled
// feature, but a direct API call must be refused too, not just unlisted.
// 404, not 403: a disabled feature's endpoints don't exist right now, as
// far as a caller is concerned - not "exists, but you're not allowed".
export async function requireFeature(key: FeatureFlagKey): Promise<void> {
  const enabled = await flags.getFlags();
  if (!enabled[key]) throw new HttpError(404, "Not found");
}

export async function requireLeaderOrAdmin(
  claims: Record<string, unknown>,
  chapterId: string,
  userId: string,
): Promise<void> {
  if (isAdmin(claims)) return;
  const m = await membership.getMembership(chapterId, userId);
  if (m?.role !== "leader") throw new HttpError(403, "Facilitator or Admin only");
}

// A Member can only see a chapter's actual content (its chat, topic, past
// meetings/reviews) once they've joined it - browsing the chapter
// directory itself (GET /chapters, a single chapter's own basic info, its
// recurrence rule, and its upcoming meetings/RSVP counts) stays open to
// any signed-in user, since that's how someone decides whether to join in
// the first place.
export async function requireMember(
  claims: Record<string, unknown>,
  chapterId: string,
  userId: string,
): Promise<void> {
  if (isAdmin(claims)) return;
  const m = await membership.getMembership(chapterId, userId);
  if (!m) throw new HttpError(403, "Join the chapter first");
}

// Network-wide version of requireLeaderOrAdmin: a Facilitator (a Leader
// of *any* chapter, not one specific one) or an Admin - the Topic
// Catalog isn't scoped to a chapter, so there's no single chapterId to
// check membership against the way requireLeaderOrAdmin does.
export async function requireFacilitatorOrAdmin(
  claims: Record<string, unknown>,
  userId: string,
): Promise<void> {
  if (isAdmin(claims)) return;
  const myMemberships = await membership.listMemberships(userId);
  if (!myMemberships.some((m) => m.role === "leader")) {
    throw new HttpError(403, "Facilitator or Admin only");
  }
}

export async function senderRoleFor(
  claims: Record<string, unknown>,
  chapterId: string,
  userId: string,
): Promise<{ role: SenderRole; m: Awaited<ReturnType<typeof membership.getMembership>> }> {
  if (isAdmin(claims)) return { role: "admin", m: undefined };
  const m = await membership.getMembership(chapterId, userId);
  if (!m) throw new HttpError(403, "Join the chapter first");
  return { role: m.role, m };
}

// Fans out a notification to everyone RSVP'd to a meeting except the
// Leader/Admin who just triggered it (they already know) - shared by the
// cancel and edit-details routes below, the two actions that change what
// an already-RSVP'd meeting means for the people who said they're coming.
// A soft cancel (meetings.cancelMeeting), its audit entry, and the
// meeting_canceled notification to everyone who RSVP'd - shared by the
// per-meeting DELETE .../meetings/{date} and the Admin bulk
// POST /admin/meetings/cancel so the two can't drift apart.
export async function cancelAndNotify(
  chapterId: string,
  date: string,
  actorId: string,
): Promise<void> {
  const canceled = await meetings.cancelMeeting(chapterId, date);
  await audit.record(actorId, "meeting.cancel", `${chapterId}:${date}`);
  // Its shared link now previews as canceled (meetings/og-snapshot.ts).
  await publishMeetingOgSnapshots(chapterId, { ...canceled, materialized: true });
  await notifyRsvpdMembers(chapterId, date, actorId, (chapterName) => ({
    type: "meeting_canceled",
    title: `${chapterName}'s meeting on ${date} was canceled`,
  }));
}

export async function notifyRsvpdMembers(
  chapterId: string,
  date: string,
  actorId: string,
  build: (chapterName: string) => {
    type: "meeting_canceled" | "meeting_changed";
    title: string;
    body?: string | null;
  },
): Promise<void> {
  const [chapter, rsvps] = await Promise.all([
    chapters.getChapter(chapterId),
    meetings.listRsvps(chapterId, date),
  ]);
  const { type, title, body } = build(chapter?.name ?? "Your group");
  const link = `/chapters/${chapterId}/meetings/${date}`;
  await Promise.all(
    rsvps
      .filter((r) => r.userId !== actorId)
      .map((r) =>
        notifications.createNotification({
          userId: r.userId,
          type,
          title,
          body: body ?? null,
          link,
        }),
      ),
  );
}
