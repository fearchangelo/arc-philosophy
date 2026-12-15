import { beforeEach, describe, expect, it } from "vitest";
import { mockClient } from "aws-sdk-client-mock";
import { GetCommand, PutCommand, QueryCommand } from "@aws-sdk/lib-dynamodb";
import { ddb } from "../lib/dynamo.js";
import {
  getEffectiveTopic,
  getEffectiveTopicsInRange,
  listGlobalTopics,
  publishGlobalTopic,
} from "./repo.js";

const ddbMock = mockClient(ddb);

beforeEach(() => {
  ddbMock.reset();
});

describe("getEffectiveTopic", () => {
  it("prefers the chapter override when one exists", async () => {
    ddbMock.on(GetCommand).resolvesOnce({
      Item: {
        chapterId: "c1",
        weekId: "2026-W08",
        imageUrl: "override.jpg",
        text: "Override topic",
      },
    });

    const topic = await getEffectiveTopic("c1", "2026-W08");

    expect(topic).toMatchObject({ source: "override", text: "Override topic" });
  });

  it("falls back to the global topic when there is no override", async () => {
    ddbMock
      .on(GetCommand)
      .resolvesOnce({}) // no override
      .resolvesOnce({ Item: { weekId: "2026-W08", imageUrl: "global.jpg", text: "Global topic" } });

    const topic = await getEffectiveTopic("c1", "2026-W08");

    expect(topic).toMatchObject({ source: "global", text: "Global topic" });
  });

  it("returns undefined when neither exists", async () => {
    ddbMock.on(GetCommand).resolves({});
    expect(await getEffectiveTopic("c1", "2026-W08")).toBeUndefined();
  });

  it("carries jumpOffQuestions through from an override", async () => {
    ddbMock.on(GetCommand).resolvesOnce({
      Item: {
        chapterId: "c1",
        weekId: "2026-W08",
        imageUrl: "override.jpg",
        text: "Override topic",
        jumpOffQuestions: "What is time?",
      },
    });

    const topic = await getEffectiveTopic("c1", "2026-W08");

    expect(topic).toMatchObject({ jumpOffQuestions: "What is time?" });
  });

  it("defaults jumpOffQuestions to null for a topic published before that field existed", async () => {
    ddbMock.on(GetCommand).resolvesOnce({
      Item: {
        chapterId: "c1",
        weekId: "2026-W08",
        imageUrl: "override.jpg",
        text: "Override topic",
      },
    });

    const topic = await getEffectiveTopic("c1", "2026-W08");

    expect(topic?.jumpOffQuestions).toBeNull();
  });
});

describe("getEffectiveTopicsInRange", () => {
  it("merges both kinds across weeks, the chapter's override winning its week", async () => {
    const topic = (weekId: string, text: string) => ({ weekId, text, imageUrl: "x.jpg" });
    ddbMock
      .on(QueryCommand, {
        ExpressionAttributeValues: {
          ":pk": "TOPIC#GLOBAL",
          ":from": "2026-W52",
          ":to": "2027-W02",
        },
      })
      .resolves({ Items: [topic("2026-W52", "Global A"), topic("2027-W01", "Global B")] })
      .on(QueryCommand, {
        ExpressionAttributeValues: {
          ":pk": "CHAPTER#c1",
          ":from": "TOPIC_OVERRIDE#2026-W52",
          ":to": "TOPIC_OVERRIDE#2027-W02",
        },
      })
      .resolves({ Items: [{ chapterId: "c1", ...topic("2027-W01", "Own") }] });

    const found = await getEffectiveTopicsInRange("c1", "2026-W52", "2027-W02");

    expect(found.get("2026-W52")).toMatchObject({ text: "Global A", source: "global" });
    expect(found.get("2027-W01")).toMatchObject({ text: "Own", source: "override" });
    expect(found.has("2027-W02")).toBe(false);
  });
});

describe("publishGlobalTopic", () => {
  it("defaults jumpOffQuestions to null when not given", async () => {
    ddbMock.on(PutCommand).resolves({});

    const topic = await publishGlobalTopic("2026-W08", "x.jpg", "Free Will", "admin1");

    expect(topic.jumpOffQuestions).toBeNull();
  });

  it("stores jumpOffQuestions when given (snapshotted from a catalog entry)", async () => {
    ddbMock.on(PutCommand).resolves({});

    const topic = await publishGlobalTopic(
      "2026-W08",
      "x.jpg",
      "Free Will",
      "admin1",
      "What is time?",
    );

    expect(topic.jumpOffQuestions).toBe("What is time?");
    const put = ddbMock.commandCalls(PutCommand)[0]?.args[0].input;
    expect(put?.Item).toMatchObject({ jumpOffQuestions: "What is time?" });
  });
});

describe("listGlobalTopics", () => {
  it("queries every weekly topic under the shared TOPIC#GLOBAL partition", async () => {
    ddbMock.on(QueryCommand).resolves({
      Items: [
        { weekId: "2026-W01", text: "Free Will" },
        { weekId: "2026-W02", text: "Determinism" },
      ],
    });

    const result = await listGlobalTopics();

    expect(result).toHaveLength(2);
    const query = ddbMock.commandCalls(QueryCommand)[0]?.args[0].input;
    expect(query?.KeyConditionExpression).toBe("PK = :pk");
    expect(query?.ExpressionAttributeValues).toEqual({ ":pk": "TOPIC#GLOBAL" });
  });

  it("returns an empty array when nothing's ever been published", async () => {
    ddbMock.on(QueryCommand).resolves({});
    expect(await listGlobalTopics()).toEqual([]);
  });
});
