import { beforeEach, describe, expect, it } from "vitest";
import { mockClient } from "aws-sdk-client-mock";
import { GetCommand, UpdateCommand } from "@aws-sdk/lib-dynamodb";
import { ddb } from "../lib/dynamo.js";
import { getFlags, setFlag } from "./repo.js";

const ddbMock = mockClient(ddb);

beforeEach(() => {
  ddbMock.reset();
});

describe("getFlags", () => {
  it("defaults every flag to false when nothing has ever been stored", async () => {
    ddbMock.on(GetCommand).resolves({});

    expect(await getFlags()).toEqual({
      donations: false,
      topicSuggestions: false,
      meetingInstructions: false,
      banishment: false,
      reporting: false,
    });
  });

  it("defaults a flag missing from the stored item to false, not true", async () => {
    ddbMock.on(GetCommand).resolves({ Item: { donations: true } });

    const result = await getFlags();

    expect(result.donations).toBe(true);
    expect(result.topicSuggestions).toBe(false);
    expect(result.meetingInstructions).toBe(false);
  });
});

describe("setFlag", () => {
  it("writes only the given key and re-reads the full merged record", async () => {
    ddbMock.on(UpdateCommand).resolves({});
    ddbMock.on(GetCommand).resolves({ Item: { donations: true } });

    const result = await setFlag("donations", true);

    const call = ddbMock.commandCalls(UpdateCommand)[0]?.args[0].input;
    expect(call?.ExpressionAttributeNames).toEqual({ "#k": "donations" });
    expect(call?.ExpressionAttributeValues).toEqual({ ":v": true });
    expect(result.donations).toBe(true);
  });
});
