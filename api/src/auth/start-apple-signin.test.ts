import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { mockClient } from "aws-sdk-client-mock";
import type { APIGatewayProxyEventV2 } from "aws-lambda";
import {
  AdminCreateUserCommand,
  AdminSetUserPasswordCommand,
  CognitoIdentityProviderClient,
  ListUsersCommand,
} from "@aws-sdk/client-cognito-identity-provider";
import { PutCommand, QueryCommand } from "@aws-sdk/lib-dynamodb";
import { ddb } from "../lib/dynamo.js";
import { appleToken, trustTestKey } from "./apple-test-token.js";
import { handler } from "./start-apple-signin.js";

const cognitoMock = mockClient(CognitoIdentityProviderClient);
const ddbMock = mockClient(ddb);

beforeAll(trustTestKey);

beforeEach(() => {
  cognitoMock.reset();
  ddbMock.reset();
  ddbMock.on(QueryCommand).resolves({ Count: 0 });
  ddbMock.on(PutCommand).resolves({});
});

function makeEvent(body: unknown): APIGatewayProxyEventV2 {
  return {
    body: JSON.stringify(body),
    requestContext: { http: { sourceIp: "203.0.113.1" } },
  } as unknown as APIGatewayProxyEventV2;
}

const parse = (body: unknown) => JSON.parse(body as string) as Record<string, unknown>;

describe("start-apple-signin handler", () => {
  it("rejects a missing token with 400 and calls no AWS APIs", async () => {
    const res = await handler(makeEvent({}));
    expect(res.statusCode).toBe(400);
    expect(cognitoMock.calls()).toHaveLength(0);
    expect(ddbMock.calls()).toHaveLength(0);
  });

  it("rejects an invalid token with 401 without touching Cognito", async () => {
    const res = await handler(makeEvent({ identityToken: appleToken({ aud: "com.other" }) }));
    expect(res.statusCode).toBe(401);
    expect(cognitoMock.calls()).toHaveLength(0);
  });

  it("returns 429 once the IP is over its limit", async () => {
    ddbMock.on(QueryCommand).resolves({ Count: 20 });
    const res = await handler(makeEvent({ identityToken: appleToken() }));
    expect(res.statusCode).toBe(429);
    expect(cognitoMock.calls()).toHaveLength(0);
  });

  it("creates a verified user with the Apple email and name on first sign-in", async () => {
    cognitoMock.on(ListUsersCommand).resolves({ Users: [] });
    cognitoMock.on(AdminCreateUserCommand).resolves({});
    cognitoMock.on(AdminSetUserPasswordCommand).resolves({});

    const res = await handler(
      makeEvent({ identityToken: appleToken(), givenName: " Ada ", familyName: "Lovelace" }),
    );

    expect(res.statusCode).toBe(200);
    expect(parse(res.body)).toEqual({ username: "someone@example.com" });
    const create = cognitoMock.commandCalls(AdminCreateUserCommand)[0]?.args[0].input;
    expect(create?.Username).toBe("someone@example.com");
    expect(create?.MessageAction).toBe("SUPPRESS");
    expect(create?.UserAttributes).toEqual([
      { Name: "email", Value: "someone@example.com" },
      { Name: "email_verified", Value: "true" },
      { Name: "given_name", Value: "Ada" },
      { Name: "family_name", Value: "Lovelace" },
    ]);
    expect(cognitoMock.commandCalls(AdminSetUserPasswordCommand)[0]?.args[0].input.Permanent).toBe(
      true,
    );
  });

  it("signs an existing verified email user into their own account", async () => {
    cognitoMock.on(ListUsersCommand).resolves({
      Users: [
        { Username: "Google_1", UserStatus: "EXTERNAL_PROVIDER" },
        {
          Username: "abc-sub",
          UserStatus: "CONFIRMED",
          Attributes: [{ Name: "email_verified", Value: "true" }],
        },
      ],
    });

    const res = await handler(makeEvent({ identityToken: appleToken() }));

    expect(res.statusCode).toBe(200);
    expect(parse(res.body)).toEqual({ username: "someone@example.com" });
    expect(cognitoMock.commandCalls(AdminCreateUserCommand)).toHaveLength(0);
  });

  it("creates a separate native user when only a Google user has the email", async () => {
    cognitoMock.on(ListUsersCommand).resolves({
      Users: [{ Username: "Google_1", UserStatus: "EXTERNAL_PROVIDER" }],
    });
    cognitoMock.on(AdminCreateUserCommand).resolves({});
    cognitoMock.on(AdminSetUserPasswordCommand).resolves({});

    const res = await handler(makeEvent({ identityToken: appleToken() }));

    expect(res.statusCode).toBe(200);
    expect(cognitoMock.commandCalls(AdminCreateUserCommand)).toHaveLength(1);
  });

  it("refuses to take over an unconfirmed email sign-up", async () => {
    cognitoMock.on(ListUsersCommand).resolves({
      Users: [
        {
          Username: "abc-sub",
          UserStatus: "UNCONFIRMED",
          Attributes: [{ Name: "email_verified", Value: "false" }],
        },
      ],
    });

    const res = await handler(makeEvent({ identityToken: appleToken() }));

    expect(res.statusCode).toBe(409);
    expect(cognitoMock.commandCalls(AdminCreateUserCommand)).toHaveLength(0);
  });
});
