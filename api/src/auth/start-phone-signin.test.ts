import { beforeEach, describe, expect, it } from "vitest";
import { mockClient } from "aws-sdk-client-mock";
import type { APIGatewayProxyEventV2 } from "aws-lambda";
import {
  AdminCreateUserCommand,
  AdminSetUserPasswordCommand,
  CognitoIdentityProviderClient,
  ListUsersCommand,
  UsernameExistsException,
} from "@aws-sdk/client-cognito-identity-provider";
import { PutCommand, QueryCommand } from "@aws-sdk/lib-dynamodb";
import { ddb } from "../lib/dynamo.js";
import { handler } from "./start-phone-signin.js";

const cognitoMock = mockClient(CognitoIdentityProviderClient);
const ddbMock = mockClient(ddb);

beforeEach(() => {
  process.env.PHONE_SIGNIN_ENABLED = "true";
  cognitoMock.reset();
  ddbMock.reset();
  // Under the rate limit by default - individual tests override this to
  // exercise the 429 paths.
  ddbMock.on(QueryCommand).resolves({ Count: 0 });
  ddbMock.on(PutCommand).resolves({});
});

function makeEvent(body: unknown): APIGatewayProxyEventV2 {
  return {
    body: JSON.stringify(body),
    requestContext: { http: { sourceIp: "203.0.113.1" } },
  } as unknown as APIGatewayProxyEventV2;
}

describe("start-phone-signin handler", () => {
  it("returns 503 and calls no AWS APIs while phone sign-in is disabled", async () => {
    process.env.PHONE_SIGNIN_ENABLED = "false";

    const res = await handler(makeEvent({ phoneNumber: "+16045551234" }));

    expect(res.statusCode).toBe(503);
    expect(cognitoMock.calls()).toHaveLength(0);
    expect(ddbMock.calls()).toHaveLength(0);
  });

  it("rejects a malformed phone number with 400 and calls no AWS APIs", async () => {
    const res = await handler(makeEvent({ phoneNumber: "555-1234" }));

    expect(res.statusCode).toBe(400);
    expect(cognitoMock.calls()).toHaveLength(0);
  });

  it("rejects a missing phoneNumber field with 400", async () => {
    const res = await handler(makeEvent({}));
    expect(res.statusCode).toBe(400);
  });

  it("returns the existing user's email-alias username, read from their attributes (not .Username)", async () => {
    // ListUsers' Username field is Cognito's opaque internal identifier,
    // which the public InitiateAuth this bootstraps for can't actually
    // resolve (confirmed against the real deployed pool - see this file's
    // header comment) - only the email attribute/alias works there.
    cognitoMock.on(ListUsersCommand).resolves({
      Users: [
        {
          Username: "cognito-internal-sub-not-usable-here",
          Attributes: [{ Name: "email", Value: "existing-uuid@phone.invalid" }],
        },
      ],
    });

    const res = await handler(makeEvent({ phoneNumber: "+14155552671" }));

    expect(res.statusCode).toBe(200);
    expect(JSON.parse(res.body ?? "{}")).toEqual({ username: "existing-uuid@phone.invalid" });
    expect(cognitoMock.commandCalls(AdminCreateUserCommand)).toHaveLength(0);
    expect(cognitoMock.commandCalls(AdminSetUserPasswordCommand)).toHaveLength(0);
  });

  it("looks up the existing user by the phone_number attribute, not by Username", async () => {
    cognitoMock.on(ListUsersCommand).resolves({
      Users: [{ Attributes: [{ Name: "email", Value: "existing-uuid@phone.invalid" }] }],
    });

    await handler(makeEvent({ phoneNumber: "+14155552671" }));

    const call = cognitoMock.commandCalls(ListUsersCommand)[0]?.args[0].input;
    expect(call?.Filter).toBe('phone_number = "+14155552671"');
  });

  it("creates the user with, and returns, an email-shaped placeholder username on first sign-in", async () => {
    // auth.ts's UserPool has UsernameAttributes: ["email"] (immutable -
    // see this file's header comment) - Cognito rejects ANY non-email-
    // shaped Username at AdminCreateUser time, a phone number or a plain
    // UUID alike, both with "Username should be an email".
    cognitoMock.on(ListUsersCommand).resolves({ Users: [] });
    cognitoMock.on(AdminCreateUserCommand).resolves({});
    cognitoMock.on(AdminSetUserPasswordCommand).resolves({});

    const res = await handler(makeEvent({ phoneNumber: "+14155552671" }));

    expect(res.statusCode).toBe(200);
    const { username } = JSON.parse(res.body ?? "{}") as { username: string };
    expect(username).not.toBe("+14155552671");
    expect(username).toMatch(/^[0-9a-f-]{36}@phone\.invalid$/);

    const createCall = cognitoMock.commandCalls(AdminCreateUserCommand)[0]?.args[0].input;
    expect(createCall?.Username).toBe(username);
    expect(createCall?.MessageAction).toBe("SUPPRESS");
    expect(createCall?.UserAttributes).toEqual(
      expect.arrayContaining([{ Name: "phone_number", Value: "+14155552671" }]),
    );

    const passwordCall = cognitoMock.commandCalls(AdminSetUserPasswordCommand)[0]?.args[0].input;
    expect(passwordCall?.Username).toBe(username);
    expect(passwordCall?.Permanent).toBe(true);
    expect(passwordCall?.Password).toBeTruthy();
  });

  it("resolves a concurrent-creation race (UsernameExistsException) by re-looking-up the phone number", async () => {
    cognitoMock
      .on(ListUsersCommand)
      .resolvesOnce({ Users: [] }) // first check: not found yet
      .resolvesOnce({
        Users: [{ Attributes: [{ Name: "email", Value: "winner@phone.invalid" }] }],
      }); // re-check after the race
    cognitoMock
      .on(AdminCreateUserCommand)
      .rejects(new UsernameExistsException({ message: "exists", $metadata: {} }));

    const res = await handler(makeEvent({ phoneNumber: "+14155552671" }));

    expect(res.statusCode).toBe(200);
    expect(JSON.parse(res.body ?? "{}")).toEqual({ username: "winner@phone.invalid" });
    expect(cognitoMock.commandCalls(AdminSetUserPasswordCommand)).toHaveLength(0);
  });

  it("returns 500 on an unexpected Cognito error, without leaking details", async () => {
    cognitoMock.on(ListUsersCommand).rejects(new Error("network blip"));

    const res = await handler(makeEvent({ phoneNumber: "+14155552671" }));

    expect(res.statusCode).toBe(500);
    expect(JSON.parse(res.body ?? "{}").error).not.toContain("network blip");
  });

  it("returns 429 and calls no Cognito APIs once the same phone number is over its limit", async () => {
    ddbMock.on(QueryCommand).resolves({ Count: 3 });

    const res = await handler(makeEvent({ phoneNumber: "+14155552671" }));

    expect(res.statusCode).toBe(429);
    expect(cognitoMock.calls()).toHaveLength(0);
  });

  it("returns 429 once the source IP is over its (looser) limit, even for a fresh phone number", async () => {
    ddbMock.on(QueryCommand).callsFake((input) => ({
      Count: String(input.ExpressionAttributeValues?.[":pk"]).startsWith("RATE_LIMIT#ip#") ? 10 : 0,
    }));

    const res = await handler(makeEvent({ phoneNumber: "+14155552671" }));

    expect(res.statusCode).toBe(429);
    expect(cognitoMock.calls()).toHaveLength(0);
  });
});
