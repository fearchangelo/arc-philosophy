import { beforeEach, describe, expect, it } from "vitest";
import { mockClient } from "aws-sdk-client-mock";
import { GetCommand, QueryCommand, TransactWriteCommand } from "@aws-sdk/lib-dynamodb";
import { ddb } from "../lib/dynamo.js";
import {
  adjustMemberCount,
  createChapter,
  getChapter,
  listChapters,
  setChapterStatus,
  updateChapter,
} from "./repo.js";
import type { Chapter } from "../types.js";

const ddbMock = mockClient(ddb);

beforeEach(() => {
  ddbMock.reset();
});

const baseInput = {
  name: "Montreal",
  city: "Montreal",
  country: "Canada",
  language: "en",
  timezone: "America/Toronto",
  logoUrl: null,
  groupPhotoUrl: null,
  lat: 45.5,
  lng: -73.6,
};

describe("createChapter", () => {
  it("writes both the metadata and directory copies in one transaction", async () => {
    ddbMock.on(TransactWriteCommand).resolves({});

    const chapter = await createChapter(baseInput);

    expect(chapter.mode).toBe("open");
    expect(chapter.id).toBeTruthy();
    expect(chapter.memberCount).toBe(0);
    const call = ddbMock.commandCalls(TransactWriteCommand)[0]?.args[0].input;
    expect(call?.TransactItems).toHaveLength(2);
  });
});

describe("updateChapter", () => {
  it("throws when the chapter does not exist", async () => {
    ddbMock.on(GetCommand).resolves({});
    await expect(updateChapter("missing", { name: "New Name" })).rejects.toThrow(/not found/);
  });

  it("merges edits onto the existing chapter and keeps the directory copy in sync", async () => {
    const existing: Chapter = {
      id: "c1",
      ...baseInput,
      mode: "open",
      createdAt: "2026-01-01T00:00:00.000Z",
      memberCount: 3,
      status: "active",
      defaultMeetingAddress: null,
      meetingInstructions: null,
      stateProvince: null,
      donationUrl: null,
      description: null,
    };
    ddbMock.on(GetCommand).resolves({ Item: existing });
    ddbMock.on(TransactWriteCommand).resolves({});

    const updated = await updateChapter("c1", { city: "Laval" });

    expect(updated.city).toBe("Laval");
    expect(updated.name).toBe("Montreal");
    const call = ddbMock.commandCalls(TransactWriteCommand)[0]?.args[0].input;
    expect(call?.TransactItems).toHaveLength(2);
  });

  it("preserves memberCount through an edit instead of resetting it", async () => {
    const existing: Chapter = {
      id: "c1",
      ...baseInput,
      mode: "open",
      createdAt: "2026-01-01T00:00:00.000Z",
      memberCount: 12,
      status: "active",
      defaultMeetingAddress: null,
      meetingInstructions: null,
      stateProvince: null,
      donationUrl: null,
      description: null,
    };
    ddbMock.on(GetCommand).resolves({ Item: existing });
    ddbMock.on(TransactWriteCommand).resolves({});

    const updated = await updateChapter("c1", { city: "Laval" });

    expect(updated.memberCount).toBe(12);
    const call = ddbMock.commandCalls(TransactWriteCommand)[0]?.args[0].input;
    const directoryPut = call?.TransactItems?.[1]?.Put;
    expect(directoryPut?.Item).toMatchObject({ memberCount: 12 });
  });

  it("sets the default meeting address and instructions", async () => {
    const existing: Chapter = {
      id: "c1",
      ...baseInput,
      mode: "open",
      createdAt: "2026-01-01T00:00:00.000Z",
      memberCount: 0,
      status: "active",
      defaultMeetingAddress: null,
      meetingInstructions: null,
      stateProvince: null,
      donationUrl: null,
      description: null,
    };
    ddbMock.on(GetCommand).resolves({ Item: existing });
    ddbMock.on(TransactWriteCommand).resolves({});

    const updated = await updateChapter("c1", {
      defaultMeetingAddress: "123 Main St",
      meetingInstructions: "Ring unit 4B",
    });

    expect(updated.defaultMeetingAddress).toBe("123 Main St");
    expect(updated.meetingInstructions).toBe("Ring unit 4B");
  });
});

describe("getChapter / listChapters", () => {
  it("returns undefined for a missing chapter", async () => {
    ddbMock.on(GetCommand).resolves({});
    expect(await getChapter("nope")).toBeUndefined();
  });

  it("sorts by distance when a location is given", async () => {
    ddbMock.on(QueryCommand).resolves({
      Items: [
        { id: "far", name: "Far", city: "Vancouver", country: "Canada", lat: 49.28, lng: -123.12 },
        { id: "near", name: "Near", city: "Montreal", country: "Canada", lat: 45.5, lng: -73.6 },
      ],
    });

    const result = await listChapters({ lat: 45.5, lng: -73.6 });

    expect(result[0].id).toBe("near");
    expect(result[0].distanceKm).toBeCloseTo(0, 5);
  });

  it("reads memberCount straight off the directory item, with no extra query", async () => {
    ddbMock.on(QueryCommand, { ExpressionAttributeValues: { ":pk": "CHAPTERS" } }).resolves({
      Items: [{ id: "c1", name: "A", city: "X", country: "Y", lat: 0, lng: 0, memberCount: 7 }],
    });

    const result = await listChapters();

    expect(result[0].memberCount).toBe(7);
    // Exactly the one directory Query - no per-chapter Select: COUNT fan-out.
    expect(ddbMock.commandCalls(QueryCommand)).toHaveLength(1);
  });
});

describe("adjustMemberCount", () => {
  it("adds the given delta to both the metadata and directory copies", async () => {
    ddbMock.on(TransactWriteCommand).resolves({});

    await adjustMemberCount("c1", 1);

    const call = ddbMock.commandCalls(TransactWriteCommand)[0]?.args[0].input;
    expect(call?.TransactItems).toHaveLength(2);
    expect(call?.TransactItems?.[0]?.Update?.Key).toEqual({ PK: "CHAPTER#c1", SK: "METADATA" });
    expect(call?.TransactItems?.[1]?.Update?.Key).toEqual({ PK: "CHAPTERS", SK: "CHAPTER#c1" });
    for (const item of call?.TransactItems ?? []) {
      expect(item.Update?.UpdateExpression).toBe("ADD memberCount :delta");
      expect(item.Update?.ExpressionAttributeValues).toEqual({ ":delta": 1 });
    }
  });

  it("supports a negative delta for leaving", async () => {
    ddbMock.on(TransactWriteCommand).resolves({});

    await adjustMemberCount("c1", -1);

    const call = ddbMock.commandCalls(TransactWriteCommand)[0]?.args[0].input;
    for (const item of call?.TransactItems ?? []) {
      expect(item.Update?.ExpressionAttributeValues).toEqual({ ":delta": -1 });
    }
  });
});

describe("setChapterStatus", () => {
  it("sets status on both the metadata and directory copies", async () => {
    ddbMock.on(TransactWriteCommand).resolves({});

    await setChapterStatus("c1", "inactive");

    const call = ddbMock.commandCalls(TransactWriteCommand)[0]?.args[0].input;
    expect(call?.TransactItems).toHaveLength(2);
    expect(call?.TransactItems?.[0]?.Update?.Key).toEqual({ PK: "CHAPTER#c1", SK: "METADATA" });
    expect(call?.TransactItems?.[1]?.Update?.Key).toEqual({ PK: "CHAPTERS", SK: "CHAPTER#c1" });
    for (const item of call?.TransactItems ?? []) {
      expect(item.Update?.UpdateExpression).toBe("SET #status = :status");
      expect(item.Update?.ExpressionAttributeValues).toEqual({ ":status": "inactive" });
    }
  });
});
