import { beforeEach, describe, expect, it } from "vitest";
import { mockClient } from "aws-sdk-client-mock";
import { TransactionCanceledException } from "@aws-sdk/client-dynamodb";
import {
  GetCommand,
  PutCommand,
  QueryCommand,
  TransactWriteCommand,
  UpdateCommand,
} from "@aws-sdk/lib-dynamodb";
import { ddb } from "../lib/dynamo.js";
import {
  dismissReview,
  getReview,
  isReviewDismissed,
  listReviewsForMeeting,
  submitReview,
} from "./reviews-repo.js";

const ddbMock = mockClient(ddb);

beforeEach(() => {
  ddbMock.reset();
});

describe("submitReview", () => {
  it("writes the review and increments meetingsAttended in one transaction on first submission", async () => {
    ddbMock.on(TransactWriteCommand).resolves({});

    const result = await submitReview("c1", "2026-01-01", "u1", "Alice", 5, "Great talk!");

    expect(result).toMatchObject({ chapterId: "c1", date: "2026-01-01", userId: "u1", rating: 5 });
    const call = ddbMock.commandCalls(TransactWriteCommand)[0]?.args[0].input;
    expect(call?.TransactItems).toHaveLength(2);
    expect(call?.TransactItems?.[0].Put?.ConditionExpression).toBe("attribute_not_exists(PK)");
    expect(call?.TransactItems?.[1].Update?.Key).toEqual({ PK: "CHAPTER#c1", SK: "MEMBER#u1" });
    expect(call?.TransactItems?.[1].Update?.UpdateExpression).toBe("ADD meetingsAttended :one");
  });

  it("updates rating/comment without re-incrementing attendance on resubmission", async () => {
    ddbMock
      .on(TransactWriteCommand)
      .rejects(new TransactionCanceledException({ message: "cancelled", $metadata: {} }));
    ddbMock.on(GetCommand).resolves({
      Item: {
        chapterId: "c1",
        date: "2026-01-01",
        userId: "u1",
        userName: "Alice",
        rating: 3,
        comment: "It was ok",
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-01T00:00:00.000Z",
      },
    });
    ddbMock.on(UpdateCommand).resolves({});

    const result = await submitReview("c1", "2026-01-01", "u1", "Alice", 5, "Actually great!");

    expect(result.rating).toBe(5);
    expect(result.comment).toBe("Actually great!");
    expect(ddbMock.commandCalls(UpdateCommand)).toHaveLength(1);
    // Regression check: "rating" and "comment" are DynamoDB reserved
    // keywords - aws-sdk-client-mock doesn't validate that, so this only
    // catches a regression by asserting the expression aliases them via
    // ExpressionAttributeNames rather than using the bare words.
    const update = ddbMock.commandCalls(UpdateCommand)[0].args[0].input;
    expect(update.ExpressionAttributeNames).toEqual({ "#rating": "rating", "#comment": "comment" });
    expect(update.UpdateExpression).toContain("#rating");
    expect(update.UpdateExpression).toContain("#comment");
  });

  it("throws a clear error when the transaction fails and there's no existing review (not a member)", async () => {
    ddbMock
      .on(TransactWriteCommand)
      .rejects(new TransactionCanceledException({ message: "cancelled", $metadata: {} }));
    ddbMock.on(GetCommand).resolves({});

    await expect(submitReview("c1", "2026-01-01", "u1", "Alice", 5, "x")).rejects.toThrow(
      /not a member/,
    );
    expect(ddbMock.commandCalls(UpdateCommand)).toHaveLength(0);
  });
});

describe("getReview / listReviewsForMeeting", () => {
  it("returns undefined when there is no review", async () => {
    ddbMock.on(GetCommand).resolves({});
    expect(await getReview("c1", "2026-01-01", "u1")).toBeUndefined();
  });

  it("queries only this meeting's reviews", async () => {
    ddbMock.on(QueryCommand).resolves({ Items: [{ userId: "u1", rating: 4 }] });

    const result = await listReviewsForMeeting("c1", "2026-01-01");

    expect(result).toEqual([{ userId: "u1", rating: 4 }]);
    const call = ddbMock.commandCalls(QueryCommand)[0]?.args[0].input;
    expect(call?.ExpressionAttributeValues).toEqual({
      ":pk": "CHAPTER#c1",
      ":prefix": "MEETING#2026-01-01#REVIEW#",
    });
  });
});

describe("dismissReview / isReviewDismissed", () => {
  it("stores the dismissal as a non-REVIEW# sibling of the meeting and reads it back", async () => {
    ddbMock.on(PutCommand).resolves({});
    ddbMock.on(GetCommand).resolves({ Item: { userId: "u1" } });

    await dismissReview("c1", "2026-01-01", "u1");
    const key = {
      PK: "CHAPTER#c1",
      SK: "MEETING#2026-01-01#REVIEW_DISMISSED#u1",
    };
    expect(ddbMock.commandCalls(PutCommand)[0]?.args[0].input.Item).toMatchObject(key);

    expect(await isReviewDismissed("c1", "2026-01-01", "u1")).toBe(true);
    expect(ddbMock.commandCalls(GetCommand)[0]?.args[0].input.Key).toEqual(key);
  });

  it("is false when nothing was dismissed", async () => {
    ddbMock.on(GetCommand).resolves({});
    expect(await isReviewDismissed("c1", "2026-01-01", "u1")).toBe(false);
  });
});
