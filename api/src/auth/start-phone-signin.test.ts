import { beforeEach, describe, expect, it } from "vitest";
import { mockClient } from "aws-sdk-client-mock";
import type { APIGatewayProxyEventV2 } from "aws-lambda";
import {
  AdminCreateUserCommand,
  AdminGetUserCommand,
  AdminSetUserPasswordCommand,
  CognitoIdentityProviderClient,
  UsernameExistsException,
  UserNotFoundException,
} from "@aws-sdk/client-cognito-identity-provider";
import { handler } from "./start-phone-signin.js";

const cognitoMock = mockClient(CognitoIdentityProviderClient);

beforeEach(() => {
  cognitoMock.reset();
});

function makeEvent(body: unknown): APIGatewayProxyEventV2 {
  return { body: JSON.stringify(body) } as unknown as APIGatewayProxyEventV2;
}

describe("start-phone-signin handler", () => {
  it("rejects a malformed phone number with 400 and calls no AWS APIs", async () => {
    const res = await handler(makeEvent({ phoneNumber: "555-1234" }));

    expect(res.statusCode).toBe(400);
    expect(cognitoMock.calls()).toHaveLength(0);
  });

  it("rejects a missing phoneNumber field with 400", async () => {
    const res = await handler(makeEvent({}));
    expect(res.statusCode).toBe(400);
  });

  it("returns 200 without creating a user when one already exists", async () => {
    cognitoMock.on(AdminGetUserCommand).resolves({ Username: "+14155552671" });

    const res = await handler(makeEvent({ phoneNumber: "+14155552671" }));

    expect(res.statusCode).toBe(200);
    expect(cognitoMock.commandCalls(AdminCreateUserCommand)).toHaveLength(0);
    expect(cognitoMock.commandCalls(AdminSetUserPasswordCommand)).toHaveLength(0);
  });

  it("creates the user and sets a permanent password on first sign-in", async () => {
    cognitoMock
      .on(AdminGetUserCommand)
      .rejects(new UserNotFoundException({ message: "not found", $metadata: {} }));
    cognitoMock.on(AdminCreateUserCommand).resolves({});
    cognitoMock.on(AdminSetUserPasswordCommand).resolves({});

    const res = await handler(makeEvent({ phoneNumber: "+14155552671" }));

    expect(res.statusCode).toBe(200);

    const createCall = cognitoMock.commandCalls(AdminCreateUserCommand)[0]?.args[0].input;
    expect(createCall?.Username).toBe("+14155552671");
    expect(createCall?.MessageAction).toBe("SUPPRESS");
    expect(createCall?.UserAttributes).toEqual(
      expect.arrayContaining([{ Name: "phone_number", Value: "+14155552671" }]),
    );

    const passwordCall = cognitoMock.commandCalls(AdminSetUserPasswordCommand)[0]?.args[0].input;
    expect(passwordCall?.Permanent).toBe(true);
    expect(passwordCall?.Password).toBeTruthy();
  });

  it("treats a concurrent-creation race (UsernameExistsException) as success", async () => {
    cognitoMock
      .on(AdminGetUserCommand)
      .rejects(new UserNotFoundException({ message: "not found", $metadata: {} }));
    cognitoMock
      .on(AdminCreateUserCommand)
      .rejects(new UsernameExistsException({ message: "exists", $metadata: {} }));

    const res = await handler(makeEvent({ phoneNumber: "+14155552671" }));

    expect(res.statusCode).toBe(200);
    expect(cognitoMock.commandCalls(AdminSetUserPasswordCommand)).toHaveLength(0);
  });

  it("returns 500 on an unexpected Cognito error, without leaking details", async () => {
    cognitoMock.on(AdminGetUserCommand).rejects(new Error("network blip"));

    const res = await handler(makeEvent({ phoneNumber: "+14155552671" }));

    expect(res.statusCode).toBe(500);
    expect(JSON.parse(res.body ?? "{}").error).not.toContain("network blip");
  });
});
