import { beforeEach, describe, expect, it, vi } from "vitest";
import { mockClient } from "aws-sdk-client-mock";
import { DeleteCommand, ScanCommand, UpdateCommand } from "@aws-sdk/lib-dynamodb";
import { ddb } from "../lib/dynamo.js";

vi.mock("../chapters/repo.js");
vi.mock("../chapters/membership-repo.js");
vi.mock("../admin/users-repo.js");
vi.mock("../media/presign.js");

import { getChapter } from "../chapters/repo.js";
import { leaveChapter } from "../chapters/membership-repo.js";
import { deleteCognitoUser, getUserSummary } from "../admin/users-repo.js";
import { deleteProfilePhotos } from "../media/presign.js";
import { classify, DELETED_USER, deletePersonalData, exportPersonalData } from "./personal-data.js";

const ddbMock = mockClient(ddb);
const SUB = "u1";

// One of everything the app can hold about u1, plus records of other
// people's that only name u1 as who did something.
const ITEMS = [
  { PK: "USER#u1", SK: "PROFILE", userId: "u1", displayName: "Priya Shah" },
  { PK: "USER#u1", SK: "NOTIFICATION#n1", userId: "u1", title: "Hi" },
  { PK: "USER#u1", SK: "DEVICE#d1", userId: "u1", platform: "android", token: "secret" },
  {
    PK: "CHAPTER#c1",
    SK: "MEMBER#u1",
    chapterId: "c1",
    userId: "u1",
    role: "member",
    GSI2PK: "MEMBER#u1",
  },
  { PK: "CHAPTER#c1", SK: "MEETING#2026-10-10#RSVP#u1", chapterId: "c1", userId: "u1" },
  { PK: "CHAPTER#c1", SK: "MEETING#2026-10-10#WAITLIST#u1", chapterId: "c1", userId: "u1" },
  {
    PK: "CHAPTER#c1",
    SK: "MEETING#2026-10-10#CHECKIN#u1",
    chapterId: "c1",
    userId: "u1",
    by: "lead1",
  },
  {
    PK: "CHAPTER#c1",
    SK: "MEETING#2026-10-10#REVIEW#u1",
    chapterId: "c1",
    userId: "u1",
    rating: 5,
  },
  { PK: "CHAPTER#c1", SK: "MEETING#2026-10-10#REVIEW_DISMISSED#u1", chapterId: "c1", userId: "u1" },
  {
    PK: "CHAPTER#c1",
    SK: "RSVPLOG#u1#2026-09-21T09:00:00Z#2026-10-10",
    chapterId: "c1",
    userId: "u1",
    action: "going",
  },
  { PK: "CHAPTER#c1", SK: "FACNOTE#u1", note: "Late cancels", by: "lead1" },
  { PK: "CHAPTER#c1", SK: "MESSAGE#m1", chapterId: "c1", senderId: "u1", text: "Hello" },
  {
    PK: "CHAPTER#c1",
    SK: "REPORT#r1",
    chapterId: "c1",
    reportedUserId: "u1",
    reportedBy: "other",
    reportedByName: "Other",
  },
  {
    PK: "CHAPTER#c1",
    SK: "REPORT#r2",
    chapterId: "c1",
    reportedUserId: "other",
    reportedBy: "u1",
    reportedByName: "Priya",
  },
  {
    PK: "CHAPTER#c1",
    SK: "BANNED#u1",
    chapterId: "c1",
    userId: "u1",
    bannedBy: "lead1",
    reason: "spam",
  },
  { PK: "TOPIC_SUGGESTIONS", SK: "s1", suggestedBy: "u1", suggestedByName: "Priya", name: "Luck" },
  { PK: "ADMIN#AUDIT", SK: "a1", actorId: "u1", action: "meeting.update", target: "c1:2026-10-10" },
  { PK: "ADMIN#AUDIT", SK: "a2", actorId: "admin", action: "member.mute", target: "c1:u1" },
  {
    PK: "ADMIN#ACTIVITY",
    SK: "v1",
    actorId: "u1",
    action: "meeting.rsvp",
    target: "c1:2026-10-10",
    ttl: 1,
  },
  { PK: "ADMIN#ACTIVITY", SK: "v2", actorId: "other", action: "report.create", target: "c1:u1" },
  // Someone else's records u1 only acted on, as a Facilitator.
  {
    PK: "CHAPTER#c1",
    SK: "MEETING#2026-10-10#CHECKIN#other",
    chapterId: "c1",
    userId: "other",
    by: "u1",
  },
  { PK: "CHAPTER#c1", SK: "FACNOTE#other", note: "Great host", by: "u1" },
];

beforeEach(() => {
  ddbMock.reset();
  vi.resetAllMocks();
  ddbMock.on(ScanCommand).resolves({ Items: ITEMS });
  vi.mocked(getChapter).mockResolvedValue({ id: "c1", name: "London" } as never);
  vi.mocked(getUserSummary).mockResolvedValue({
    sub: "u1",
    email: "priya@example.com",
    phone: "",
    displayName: "Priya Shah",
    createdAt: "2026-06-01T00:00:00Z",
    isAdmin: false,
  } as never);
});

describe("classify", () => {
  it("tells what each record is", () => {
    const kinds = ITEMS.map((i) => classify(i, SUB));
    expect(kinds).toEqual([
      "profile",
      "notification",
      "device",
      "membership",
      "rsvp",
      "waitlist",
      "checkIn",
      "review",
      "reviewDismissed",
      "rsvpHistory",
      "facilitatorNote",
      "chatMessage",
      "reportAbout",
      "reportFiled",
      "ban",
      "topicSuggestion",
      "auditByThem",
      "auditAboutThem",
      "activity",
      "actedOnOthers",
      "actedOnOthers",
      "actedOnOthers",
    ]);
  });
});

describe("exportPersonalData", () => {
  it("gathers everything about them, without other people's identities or secrets", async () => {
    const data = await exportPersonalData(SUB);
    expect(data.account).toMatchObject({ email: "priya@example.com", name: "Priya Shah" });
    expect(data.groups).toEqual([expect.objectContaining({ group: "London", role: "member" })]);
    expect(data.chatMessages).toEqual([expect.objectContaining({ text: "Hello" })]);
    expect(data.facilitatorNotesAboutYou).toEqual([{ note: "Late cancels" }]);
    expect(data.reportsAboutYou).toEqual([
      { group: "London", chapterId: "c1", reportedUserId: "u1" },
    ]);
    expect(data.devices).toEqual([{ userId: "u1", platform: "android" }]);
    expect(data.bans).toEqual([expect.not.objectContaining({ bannedBy: expect.anything() })]);
    expect(data.activity).toEqual([
      { actorId: "u1", action: "meeting.rsvp", target: "c1:2026-10-10" },
    ]);
    // Records u1 only acted on aren't theirs to receive.
    expect(JSON.stringify(data)).not.toContain("Great host");
    // No table keys leak into the file.
    expect(JSON.stringify(data)).not.toContain("GSI2PK");
  });
});

describe("deletePersonalData", () => {
  it("deletes their data, leaves their groups properly, scrubs them from others' records, then removes the account", async () => {
    const summary = await deletePersonalData(SUB);

    expect(leaveChapter).toHaveBeenCalledWith("c1", "u1");
    const deletedKeys = ddbMock.commandCalls(DeleteCommand).map((c) => c.args[0].input.Key?.SK);
    expect(deletedKeys).toEqual(
      expect.arrayContaining([
        "PROFILE",
        "NOTIFICATION#n1",
        "DEVICE#d1",
        "MEETING#2026-10-10#RSVP#u1",
        "MEETING#2026-10-10#WAITLIST#u1",
        "MEETING#2026-10-10#CHECKIN#u1",
        "MEETING#2026-10-10#REVIEW#u1",
        "MEETING#2026-10-10#REVIEW_DISMISSED#u1",
        "RSVPLOG#u1#2026-09-21T09:00:00Z#2026-10-10",
        "FACNOTE#u1",
        "MESSAGE#m1",
        "REPORT#r1",
        "BANNED#u1",
        "v1",
      ]),
    );
    expect(deletedKeys).not.toContain("REPORT#r2");
    expect(deletedKeys).not.toContain("FACNOTE#other");

    const updates = Object.fromEntries(
      ddbMock
        .commandCalls(UpdateCommand)
        .map((c) => [c.args[0].input.Key?.SK, c.args[0].input.ExpressionAttributeValues]),
    );
    expect(updates["REPORT#r2"]).toEqual({
      ":reportedBy": DELETED_USER,
      ":reportedByName": "Deleted member",
    });
    expect(updates["s1"]).toEqual({
      ":suggestedBy": DELETED_USER,
      ":suggestedByName": "Deleted member",
    });
    expect(updates["a1"]).toEqual({ ":actorId": DELETED_USER });
    expect(updates["a2"]).toEqual({ ":target": `c1:${DELETED_USER}` });
    expect(updates["v2"]).toEqual({ ":target": `c1:${DELETED_USER}` });
    expect(updates["MEETING#2026-10-10#CHECKIN#other"]).toEqual({ ":by": DELETED_USER });
    expect(updates["FACNOTE#other"]).toEqual({ ":by": DELETED_USER });

    expect(deleteProfilePhotos).toHaveBeenCalledWith("u1");
    expect(deleteCognitoUser).toHaveBeenCalledWith("u1");
    expect(summary).toEqual({ deleted: 14, anonymized: 7, groupsLeft: 1 });
  });
});
