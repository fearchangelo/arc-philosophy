import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../chapters/repo.js");
vi.mock("./users-repo.js");

import { getChapter } from "../chapters/repo.js";
import { describeUser } from "./users-repo.js";
import { describeAuditEntries } from "./audit-describe.js";

const CHAPTER = "11111111-1111-1111-1111-111111111111";
const ACTOR = "22222222-2222-2222-2222-222222222222";
const MEMBER = "33333333-3333-3333-3333-333333333333";
const GONE = "44444444-4444-4444-4444-444444444444";

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(getChapter).mockImplementation((id) =>
    Promise.resolve(id === CHAPTER ? ({ id, name: "Vancouver" } as never) : undefined),
  );
  vi.mocked(describeUser).mockImplementation((id) =>
    Promise.resolve(
      id === ACTOR
        ? { displayName: "Ada Admin", email: "ada@x.com" }
        : id === MEMBER
          ? { displayName: "Mo Member", email: "mo@x.com" }
          : undefined,
    ),
  );
});

describe("describeAuditEntries", () => {
  it("resolves the actor and each id in a ':'-joined target, leaving plain values as text", async () => {
    const [entry] = await describeAuditEntries([
      {
        id: "e1",
        actorId: ACTOR,
        action: "leader.appoint",
        target: `${CHAPTER}:${MEMBER}`,
        at: "x",
      },
    ]);

    expect(entry.actor).toEqual({ name: "Ada Admin", email: "ada@x.com" });
    expect(entry.targetParts).toEqual([
      { kind: "chapter", value: CHAPTER, label: "Vancouver" },
      { kind: "user", value: MEMBER, label: "Mo Member <mo@x.com>" },
    ]);
  });

  it("keeps dates/slugs as text and an unresolvable id as bare text", async () => {
    const [a, b] = await describeAuditEntries([
      {
        id: "e1",
        actorId: GONE,
        action: "meeting.cancel",
        target: `${CHAPTER}:2026-02-05`,
        at: "x",
      },
      { id: "e2", actorId: ACTOR, action: "admin.grant", target: GONE, at: "x" },
    ]);

    expect(a.actor).toEqual({ name: undefined, email: undefined });
    expect(a.targetParts[1]).toEqual({ kind: "text", value: "2026-02-05" });
    expect(b.targetParts).toEqual([{ kind: "text", value: GONE }]);
  });

  it("looks each id up once per page", async () => {
    await describeAuditEntries([
      { id: "e1", actorId: ACTOR, action: "a", target: CHAPTER, at: "x" },
      { id: "e2", actorId: ACTOR, action: "a", target: CHAPTER, at: "x" },
    ]);

    expect(describeUser).toHaveBeenCalledTimes(1);
    expect(getChapter).toHaveBeenCalledTimes(1);
  });
});
