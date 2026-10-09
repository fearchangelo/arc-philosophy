import { TransactionCanceledException } from "@aws-sdk/client-dynamodb";
import {
  GetCommand,
  PutCommand,
  QueryCommand,
  TransactWriteCommand,
  UpdateCommand,
} from "@aws-sdk/lib-dynamodb";
import { ddb, TABLE_NAME } from "../lib/dynamo.js";
import { membershipKey } from "../chapters/membership-repo.js";
import type { MeetingReview } from "../types.js";

// PK=CHAPTER#<chapterId>, SK=MEETING#<date>#REVIEW#<userId> - a sibling of
// the meeting item itself (MEETING#<date>) and its RSVPs
// (MEETING#<date>#RSVP#<userId>), same prefix-sharing pattern as
// meetings/repo.ts.
function reviewKey(chapterId: string, date: string, userId: string) {
  return { PK: `CHAPTER#${chapterId}`, SK: `MEETING#${date}#REVIEW#${userId}` };
}

// A member's "Dismiss" on Home.tsx's pending-review nudge - another
// sibling of the meeting (not REVIEW#, so listReviewsForMeeting's prefix
// never picks it up). Only its existence matters.
function reviewDismissKey(chapterId: string, date: string, userId: string) {
  return { PK: `CHAPTER#${chapterId}`, SK: `MEETING#${date}#REVIEW_DISMISSED#${userId}` };
}

export async function dismissReview(
  chapterId: string,
  date: string,
  userId: string,
): Promise<void> {
  await ddb.send(
    new PutCommand({
      TableName: TABLE_NAME,
      Item: {
        ...reviewDismissKey(chapterId, date, userId),
        chapterId,
        date,
        userId,
        dismissedAt: new Date().toISOString(),
      },
    }),
  );
}

export async function isReviewDismissed(
  chapterId: string,
  date: string,
  userId: string,
): Promise<boolean> {
  const result = await ddb.send(
    new GetCommand({ TableName: TABLE_NAME, Key: reviewDismissKey(chapterId, date, userId) }),
  );
  return Boolean(result.Item);
}

export async function getReview(
  chapterId: string,
  date: string,
  userId: string,
): Promise<MeetingReview | undefined> {
  const result = await ddb.send(
    new GetCommand({ TableName: TABLE_NAME, Key: reviewKey(chapterId, date, userId) }),
  );
  return result.Item as MeetingReview | undefined;
}

export async function listReviewsForMeeting(
  chapterId: string,
  date: string,
): Promise<MeetingReview[]> {
  const result = await ddb.send(
    new QueryCommand({
      TableName: TABLE_NAME,
      KeyConditionExpression: "PK = :pk AND begins_with(SK, :prefix)",
      ExpressionAttributeValues: {
        ":pk": `CHAPTER#${chapterId}`,
        ":prefix": `MEETING#${date}#REVIEW#`,
      },
    }),
  );
  return (result.Items ?? []) as MeetingReview[];
}

// A review is this app's only attendance signal (Membership.meetingsAttended
// - see types.ts), so the FIRST time a member reviews a given meeting, that
// counter increments alongside the review write, atomically (a
// TransactWriteCommand, not two separate calls - otherwise a crash between
// them could silently miscount). Resubmitting (changing your rating/comment
// on the same meeting) must NOT double-count attendance, so this tries the
// transactional create first and, if the review already exists, falls back
// to a plain update of just rating/comment/updatedAt.
export async function submitReview(
  chapterId: string,
  date: string,
  userId: string,
  userName: string,
  rating: MeetingReview["rating"],
  comment: string,
): Promise<MeetingReview> {
  const now = new Date().toISOString();
  const review: MeetingReview = {
    chapterId,
    date,
    userId,
    userName,
    rating,
    comment,
    createdAt: now,
    updatedAt: now,
  };

  try {
    await ddb.send(
      new TransactWriteCommand({
        TransactItems: [
          {
            Put: {
              TableName: TABLE_NAME,
              Item: { ...review, ...reviewKey(chapterId, date, userId) },
              ConditionExpression: "attribute_not_exists(PK)",
            },
          },
          {
            Update: {
              TableName: TABLE_NAME,
              Key: membershipKey(chapterId, userId),
              UpdateExpression: "ADD meetingsAttended :one",
              ConditionExpression: "attribute_exists(PK)",
              ExpressionAttributeValues: { ":one": 1 },
            },
          },
        ],
      }),
    );
    return review;
  } catch (err) {
    if (!(err instanceof TransactionCanceledException)) throw err;

    // Either this is a resubmission (the review already exists - the
    // common case) or the membership item is missing entirely. Re-fetching
    // distinguishes them without parsing CancellationReasons: if a review
    // is there, update it in place; if not, the membership condition must
    // be what failed, so this genuinely isn't a member.
    const existing = await getReview(chapterId, date, userId);
    if (!existing)
      throw new Error(`Cannot review: ${userId} is not a member of chapter ${chapterId}`);

    const updated: MeetingReview = { ...existing, rating, comment, updatedAt: now };
    await ddb.send(
      new UpdateCommand({
        TableName: TABLE_NAME,
        Key: reviewKey(chapterId, date, userId),
        // "comment" is a DynamoDB reserved keyword (and "rating" one of the
        // words the docs warn is reserved in some SDK/API versions) - both
        // need ExpressionAttributeNames or this throws
        // ValidationException: Invalid UpdateExpression at request time,
        // not at compile time, so nothing catches it without a real test.
        UpdateExpression: "SET #rating = :r, #comment = :c, updatedAt = :u",
        ExpressionAttributeNames: { "#rating": "rating", "#comment": "comment" },
        ExpressionAttributeValues: { ":r": rating, ":c": comment, ":u": now },
      }),
    );
    return updated;
  }
}
