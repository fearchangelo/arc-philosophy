import { beforeEach, describe, expect, it } from "vitest";
import { mockClient } from "aws-sdk-client-mock";
import { GetCommand, QueryCommand, TransactWriteCommand } from "@aws-sdk/lib-dynamodb";
import { ddb } from "../lib/dynamo.js";
import { createChapter, getChapter, listChapters, updateChapter } from "./repo.js";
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
    };
    ddbMock.on(GetCommand).resolves({ Item: existing });
    ddbMock.on(TransactWriteCommand).resolves({});

    const updated = await updateChapter("c1", { city: "Laval" });

    expect(updated.city).toBe("Laval");
    expect(updated.name).toBe("Montreal");
    const call = ddbMock.commandCalls(TransactWriteCommand)[0]?.args[0].input;
    expect(call?.TransactItems).toHaveLength(2);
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

  it("includes each chapter's member count via a Select: COUNT query", async () => {
    ddbMock
      .on(QueryCommand, { ExpressionAttributeValues: { ":pk": "CHAPTERS" } })
      .resolves({ Items: [{ id: "c1", name: "A", city: "X", country: "Y", lat: 0, lng: 0 }] });
    ddbMock
      .on(QueryCommand, {
        ExpressionAttributeValues: { ":pk": "CHAPTER#c1", ":prefix": "MEMBER#" },
      })
      .resolves({ Count: 7 });

    const result = await listChapters();

    expect(result[0].memberCount).toBe(7);
  });
});
