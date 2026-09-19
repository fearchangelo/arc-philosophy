import type {
  APIGatewayProxyEventV2WithJWTAuthorizer,
  APIGatewayProxyStructuredResultV2,
} from "aws-lambda";
import { isAdmin, userIdOf } from "../lib/authz.js";
import * as chapters from "../chapters/repo.js";
import * as membership from "../chapters/membership-repo.js";
import * as chat from "../chat/repo.js";
import * as audit from "../admin/audit-repo.js";
import * as users from "../admin/users-repo.js";
import { HttpError, json } from "./respond.js";
import type { SenderRole } from "../types.js";

// Routed by `event.routeKey` (each route below is registered against this
// same Lambda in infra/lib/constructs/api.ts - see that file for the exact
// method+path list). One handler, not one Lambda per route, mirroring
// arc-personal-assistant/core/src/crud/handler.ts's approach.

function body(event: APIGatewayProxyEventV2WithJWTAuthorizer): Record<string, unknown> {
  return event.body ? (JSON.parse(event.body) as Record<string, unknown>) : {};
}

function requireAdmin(claims: Record<string, unknown>): void {
  if (!isAdmin(claims)) throw new HttpError(403, "Admin only");
}

async function requireLeaderOrAdmin(
  claims: Record<string, unknown>,
  chapterId: string,
  userId: string,
): Promise<void> {
  if (isAdmin(claims)) return;
  const m = await membership.getMembership(chapterId, userId);
  if (m?.role !== "leader") throw new HttpError(403, "Leader or Admin only");
}

async function senderRoleFor(
  claims: Record<string, unknown>,
  chapterId: string,
  userId: string,
): Promise<{ role: SenderRole; m: Awaited<ReturnType<typeof membership.getMembership>> }> {
  if (isAdmin(claims)) return { role: "admin", m: undefined };
  const m = await membership.getMembership(chapterId, userId);
  if (!m) throw new HttpError(403, "Join the chapter first");
  return { role: m.role, m };
}

export async function handler(
  event: APIGatewayProxyEventV2WithJWTAuthorizer,
): Promise<APIGatewayProxyStructuredResultV2> {
  const claims = event.requestContext.authorizer?.jwt.claims ?? {};
  const userId = userIdOf(claims);
  const p = event.pathParameters ?? {};
  const q = event.queryStringParameters ?? {};

  try {
    switch (event.routeKey) {
      case "GET /chapters": {
        const near =
          q.lat && q.lng ? { lat: Number(q.lat), lng: Number(q.lng) } : undefined;
        return json(200, await chapters.listChapters(near));
      }

      case "POST /chapters": {
        requireAdmin(claims);
        const b = body(event);
        const chapter = await chapters.createChapter({
          name: b.name as string,
          city: b.city as string,
          country: b.country as string,
          language: b.language as string,
          timezone: b.timezone as string,
          logoUrl: (b.logoUrl as string | undefined) ?? null,
          groupPhotoUrl: (b.groupPhotoUrl as string | undefined) ?? null,
          lat: Number(b.lat),
          lng: Number(b.lng),
        });
        await audit.record(userId, "chapter.create", chapter.id);
        return json(201, chapter);
      }

      case "GET /chapters/{chapterId}": {
        const chapter = await chapters.getChapter(p.chapterId!);
        if (!chapter) throw new HttpError(404, "Chapter not found");
        return json(200, chapter);
      }

      case "PUT /chapters/{chapterId}": {
        requireAdmin(claims);
        const b = body(event);
        const edits: chapters.ChapterEdits = {};
        for (const field of [
          "name",
          "city",
          "country",
          "language",
          "timezone",
          "logoUrl",
          "groupPhotoUrl",
        ] as const) {
          if (b[field] !== undefined) edits[field] = b[field] as string;
        }
        if (b.lat !== undefined) edits.lat = Number(b.lat);
        if (b.lng !== undefined) edits.lng = Number(b.lng);

        const chapter = await chapters.updateChapter(p.chapterId!, edits);
        await audit.record(userId, "chapter.update", chapter.id);
        return json(200, chapter);
      }

      case "POST /chapters/{chapterId}/membership": {
        return json(200, await membership.joinChapter(p.chapterId!, userId));
      }

      case "DELETE /chapters/{chapterId}/membership": {
        await membership.leaveChapter(p.chapterId!, userId);
        return json(204, {});
      }

      case "PUT /chapters/{chapterId}/leaders/{userId}": {
        requireAdmin(claims);
        const result = await membership.setRole(p.chapterId!, p.userId!, "leader");
        await audit.record(userId, "leader.appoint", `${p.chapterId}:${p.userId}`);
        return json(200, result);
      }

      case "DELETE /chapters/{chapterId}/leaders/{userId}": {
        requireAdmin(claims);
        const result = await membership.setRole(p.chapterId!, p.userId!, "member");
        await audit.record(userId, "leader.remove", `${p.chapterId}:${p.userId}`);
        return json(200, result);
      }

      case "GET /chapters/{chapterId}/messages": {
        const { messages, nextCursor } = await chat.listMessagesSince(
          p.chapterId!,
          q.since,
        );
        const { role, m } = await senderRoleFor(claims, p.chapterId!, userId);
        const visible =
          role === "member" && m?.selfMuted
            ? messages.filter((msg) => msg.senderRole !== "member")
            : messages;
        return json(200, { messages: visible, nextCursor });
      }

      case "POST /chapters/{chapterId}/messages": {
        const chapterId = p.chapterId!;
        const { role, m } = await senderRoleFor(claims, chapterId, userId);
        if (role !== "admin") {
          if (m?.mutedByLeader) throw new HttpError(403, "You have been muted");
          const chapter = await chapters.getChapter(chapterId);
          if (chapter?.mode === "announcement-only" && role !== "leader") {
            throw new HttpError(403, "This chapter is announcement-only");
          }
        }
        const message = await chat.postMessage(chapterId, userId, role, body(event).text as string);
        return json(201, message);
      }

      case "PUT /chapters/{chapterId}/mode": {
        await requireLeaderOrAdmin(claims, p.chapterId!, userId);
        const mode = body(event).mode as "open" | "announcement-only";
        await chapters.setChapterMode(p.chapterId!, mode);
        await audit.record(userId, "chapter.mode.set", `${p.chapterId}:${mode}`);
        return json(204, {});
      }

      case "PUT /chapters/{chapterId}/members/{userId}/mute": {
        await requireLeaderOrAdmin(claims, p.chapterId!, userId);
        const muted = Boolean(body(event).muted);
        await membership.setMutedByLeader(p.chapterId!, p.userId!, muted);
        await audit.record(userId, muted ? "member.mute" : "member.unmute", `${p.chapterId}:${p.userId}`);
        return json(204, {});
      }

      case "PUT /chapters/{chapterId}/self-mute": {
        const m = await membership.getMembership(p.chapterId!, userId);
        if (!m) throw new HttpError(404, "Join the chapter first");
        await membership.setSelfMuted(p.chapterId!, userId, Boolean(body(event).selfMuted));
        return json(204, {});
      }

      case "GET /admin/audit-log": {
        requireAdmin(claims);
        const limit = q.limit ? Number(q.limit) : undefined;
        return json(200, await audit.list(limit, q.before));
      }

      case "GET /admin/users": {
        requireAdmin(claims);
        const email = q.email;
        if (!email || email.includes('"')) throw new HttpError(400, "Invalid email");
        const found = await users.findUserByEmail(email);
        if (!found) throw new HttpError(404, "No user with that email");
        return json(200, found);
      }

      default:
        return json(404, { error: "Not found" });
    }
  } catch (err) {
    if (err instanceof HttpError) return json(err.statusCode, { error: err.message });
    console.error(err);
    return json(500, { error: "Internal error" });
  }
}
