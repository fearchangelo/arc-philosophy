import { beforeEach, describe, expect, it } from "vitest";
import { mockClient } from "aws-sdk-client-mock";
import { PutCommand, QueryCommand, UpdateCommand } from "@aws-sdk/lib-dynamodb";
import { ddb } from "../lib/dynamo.js";
import { createLocation, listLocations, updateLocation, venueNameFor } from "./repo.js";

const ddbMock = mockClient(ddb);

beforeEach(() => {
  ddbMock.reset();
});

describe("locations", () => {
  it("creates a trimmed location under the group", async () => {
    ddbMock.on(PutCommand).resolves({});
    const created = await createLocation("c1", {
      name: "  The Library ",
      address: " 12 Bloomsbury Sq ",
    });
    expect(created).toMatchObject({
      chapterId: "c1",
      name: "The Library",
      address: "12 Bloomsbury Sq",
    });
    const item = ddbMock.commandCalls(PutCommand)[0]?.args[0].input.Item;
    expect(item?.PK).toBe("CHAPTER#c1");
    expect(item?.SK).toBe(`LOCATION#${created.id}`);
  });

  it("needs a name and an address", async () => {
    await expect(createLocation("c1", { name: "", address: "x" })).rejects.toThrow(/name/);
    await expect(updateLocation("c1", "l1", { name: "x", address: " " })).rejects.toThrow(
      /address/,
    );
    expect(ddbMock.commandCalls(UpdateCommand)).toHaveLength(0);
  });

  it("lists alphabetically without the table keys", async () => {
    ddbMock.on(QueryCommand).resolves({
      Items: [
        { PK: "CHAPTER#c1", SK: "LOCATION#2", id: "2", name: "Zed Cafe", address: "a" },
        { PK: "CHAPTER#c1", SK: "LOCATION#1", id: "1", name: "Arts Centre", address: "b" },
      ],
    });
    const list = await listLocations("c1");
    expect(list.map((l) => l.name)).toEqual(["Arts Centre", "Zed Cafe"]);
    expect(list[0]).not.toHaveProperty("PK");
  });
});

describe("venueNameFor", () => {
  const venues = [
    {
      id: "l1",
      chapterId: "c1",
      name: "Maison Publique, 2nd floor",
      address: "1420 Rue Peel, Montreal",
      createdAt: "x",
      updatedAt: "x",
    },
  ];

  it("names a meeting's address after the saved venue, ignoring case and spacing at the ends", () => {
    expect(venueNameFor(venues, " 1420 rue peel, Montreal ")).toBe("Maison Publique, 2nd floor");
  });

  it("is null for an address that isn't a saved venue", () => {
    expect(venueNameFor(venues, "1 Other St")).toBeNull();
  });
});
