import { beforeEach, describe, expect, it } from "vitest";
import { mockClient } from "aws-sdk-client-mock";
import { GetCommand, PutCommand } from "@aws-sdk/lib-dynamodb";
import { ddb } from "../lib/dynamo.js";
import { getEffectiveTopic, publishGlobalTopic, setChapterOverride } from "./repo.js";

const ddbMock = mockClient(ddb);

beforeEach(() => {
  ddbMock.reset();
});

describe("getEffectiveTopic", () => {
  it("prefers the chapter override when one exists", async () => {
    ddbMock.on(GetCommand).resolvesOnce({
      Item: { chapterId: "c1", weekId: "2026-W08", imageUrl: "override.jpg", text: "Override topic" },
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

  it("carries description and jumpOffQuestions through from an override", async () => {
    ddbMock.on(GetCommand).resolvesOnce({
      Item: {
        chapterId: "c1",
        weekId: "2026-W08",
        imageUrl: "override.jpg",
        text: "Override topic",
        description: "A deep dive",
        jumpOffQuestions: "What is time?",
      },
    });

    const topic = await getEffectiveTopic("c1", "2026-W08");

    expect(topic).toMatchObject({ description: "A deep dive", jumpOffQuestions: "What is time?" });
  });

  it("defaults description/jumpOffQuestions to null for a topic published before those fields existed", async () => {
    ddbMock.on(GetCommand).resolvesOnce({
      Item: { chapterId: "c1", weekId: "2026-W08", imageUrl: "override.jpg", text: "Override topic" },
    });

    const topic = await getEffectiveTopic("c1", "2026-W08");

    expect(topic?.description).toBeNull();
    expect(topic?.jumpOffQuestions).toBeNull();
  });
});

describe("publishGlobalTopic", () => {
  it("defaults description and jumpOffQuestions to null when not given", async () => {
    ddbMock.on(PutCommand).resolves({});

    const topic = await publishGlobalTopic("2026-W08", "x.jpg", "Free Will", "admin1");

    expect(topic.description).toBeNull();
    expect(topic.jumpOffQuestions).toBeNull();
  });

  it("stores description and jumpOffQuestions when given (snapshotted from a catalog entry)", async () => {
    ddbMock.on(PutCommand).resolves({});

    const topic = await publishGlobalTopic(
      "2026-W08",
      "x.jpg",
      "Free Will",
      "admin1",
      "A deep dive",
      "What is time?",
    );

    expect(topic.description).toBe("A deep dive");
    expect(topic.jumpOffQuestions).toBe("What is time?");
    const put = ddbMock.commandCalls(PutCommand)[0]?.args[0].input;
    expect(put?.Item).toMatchObject({ description: "A deep dive", jumpOffQuestions: "What is time?" });
  });
});

describe("setChapterOverride", () => {
  it("stores description and jumpOffQuestions when given", async () => {
    ddbMock.on(PutCommand).resolves({});

    const override = await setChapterOverride(
      "c1",
      "2026-W08",
      "x.jpg",
      "Override topic",
      "leader1",
      "A deep dive",
      "What is time?",
    );

    expect(override.description).toBe("A deep dive");
    expect(override.jumpOffQuestions).toBe("What is time?");
  });
});
