import { beforeEach, describe, expect, it } from "vitest";
import { mockClient } from "aws-sdk-client-mock";
import { GetCommand, PutCommand, QueryCommand } from "@aws-sdk/lib-dynamodb";
import { ddb } from "../lib/dynamo.js";
import { createTopic, getTopic, listTopics, slugify } from "./repo.js";

const ddbMock = mockClient(ddb);

beforeEach(() => {
  ddbMock.reset();
});

describe("slugify", () => {
  it("lowercases, strips accents, and hyphenates", () => {
    expect(slugify("Free Will")).toBe("free-will");
    expect(slugify("AI & Its Effects")).toBe("ai-its-effects");
    expect(slugify("Revenge, Regret, Redemption")).toBe("revenge-regret-redemption");
  });
});

describe("createTopic", () => {
  it("rejects a name with no letters or numbers", async () => {
    await expect(createTopic("&&&", "x")).rejects.toThrow(/must contain/);
    expect(ddbMock.commandCalls(PutCommand)).toHaveLength(0);
  });

  it("stores the entry keyed by its slug", async () => {
    ddbMock.on(PutCommand).resolves({});

    const entry = await createTopic("Free Will", "Do we really choose, or only feel like we do?");

    expect(entry.slug).toBe("free-will");
    expect(entry.imageUrl).toBeNull();
    expect(entry.jumpOffQuestions).toBeNull();
    const item = ddbMock.commandCalls(PutCommand)[0]?.args[0].input.Item;
    expect(item).toMatchObject({ PK: "TOPIC_CATALOG", SK: "free-will", name: "Free Will" });
  });

  it("stores the image and jump-off questions when given", async () => {
    ddbMock.on(PutCommand).resolves({});

    const entry = await createTopic(
      "Free Will",
      "Do we really choose?",
      "https://x/free-will.jpg",
      "Do you feel free? What would change your mind?",
    );

    expect(entry.imageUrl).toBe("https://x/free-will.jpg");
    expect(entry.jumpOffQuestions).toBe("Do you feel free? What would change your mind?");
  });
});

describe("getTopic", () => {
  it("returns undefined when nothing matches the slug", async () => {
    ddbMock.on(GetCommand).resolves({});
    expect(await getTopic("nope")).toBeUndefined();
  });
});

describe("listTopics", () => {
  it("sorts alphabetically by name", async () => {
    ddbMock.on(QueryCommand).resolves({
      Items: [
        { slug: "nihilism", name: "Nihilism", description: "d", createdAt: "" },
        { slug: "ego", name: "Ego", description: "d", createdAt: "" },
      ],
    });

    const topics = await listTopics();

    expect(topics.map((t) => t.name)).toEqual(["Ego", "Nihilism"]);
  });
});
