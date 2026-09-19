import { beforeEach, describe, expect, it } from "vitest";
import { mockClient } from "aws-sdk-client-mock";
import { GetCommand } from "@aws-sdk/lib-dynamodb";
import { ddb } from "../lib/dynamo.js";
import { getEffectiveTopic } from "./repo.js";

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
});
