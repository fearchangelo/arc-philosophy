import { getChapter } from "../chapters/repo.js";
import { describeUser } from "./users-repo.js";
import type { AuditLogEntry } from "../types.js";

/** One piece of an entry's `target` - audit.record targets are a
 *  ":"-joined mix of ids and plain values ("<chapterId>:<userId>",
 *  "<chapterId>:<date>", a slug, "3 meeting(s)", ...), so each part is
 *  resolved independently. */
export interface AuditTargetPart {
  kind: "chapter" | "user" | "text";
  /** The raw value as recorded - the id for chapter/user. */
  value: string;
  /** Chapter name, or "Name <email>" for a user - undefined for text, or
   *  for an id that no longer resolves (e.g. a deleted account). */
  label?: string;
}

export interface DescribedAuditLogEntry extends AuditLogEntry {
  actor: { name?: string; email?: string };
  targetParts: AuditTargetPart[];
}

// Chapter ids and Cognito subs are both UUIDs - anything else (dates,
// slugs, modes, week ids, counts) is plain text.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Enriches a page of audit entries for the Audit Log screen
// (AdminAuditLog.tsx). Lookups are memoized per call, since a page
// usually repeats the same handful of actors/chapters many times over.
export async function describeAuditEntries(
  entries: AuditLogEntry[],
): Promise<DescribedAuditLogEntry[]> {
  const users = new Map<string, ReturnType<typeof describeUser>>();
  const chapters = new Map<string, ReturnType<typeof getChapter>>();
  const user = (id: string) => {
    if (!users.has(id)) {
      users.set(
        id,
        describeUser(id).catch(() => undefined),
      );
    }
    return users.get(id)!;
  };
  const chapter = (id: string) => {
    if (!chapters.has(id)) {
      chapters.set(
        id,
        getChapter(id).catch(() => undefined),
      );
    }
    return chapters.get(id)!;
  };

  async function describePart(value: string): Promise<AuditTargetPart> {
    if (!UUID.test(value)) return { kind: "text", value };
    // Try chapter first - one GetItem - before the user lookup, which
    // costs a Cognito ListUsers call.
    const c = await chapter(value);
    if (c) return { kind: "chapter", value, label: c.name };
    const u = await user(value);
    if (u) return { kind: "user", value, label: `${u.displayName} <${u.email}>` };
    return { kind: "text", value };
  }

  return Promise.all(
    entries.map(async (entry) => {
      const [actor, targetParts] = await Promise.all([
        user(entry.actorId),
        Promise.all(entry.target.split(":").map(describePart)),
      ]);
      return {
        ...entry,
        actor: { name: actor?.displayName, email: actor?.email },
        targetParts,
      };
    }),
  );
}
