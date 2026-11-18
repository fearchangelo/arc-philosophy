import { beforeEach, describe, expect, it } from "vitest";
import { mockClient } from "aws-sdk-client-mock";
import { PublishCommand, SNSClient } from "@aws-sdk/client-sns";
import type { CreateAuthChallengeTriggerEvent } from "aws-lambda";
import { sendChallenge } from "./create-challenge.js";

const snsMock = mockClient(SNSClient);

beforeEach(() => {
  snsMock.reset();
});

function makeEvent(session: CreateAuthChallengeTriggerEvent["request"]["session"] = []) {
  return {
    request: {
      userAttributes: { phone_number: "+14155552671" },
      challengeName: "CUSTOM_CHALLENGE",
      session,
    },
    response: {
      publicChallengeParameters: {},
      privateChallengeParameters: {},
      challengeMetadata: "",
    },
  } as unknown as CreateAuthChallengeTriggerEvent;
}

describe("create-challenge handler", () => {
  it("sends the OTP by SMS to the user's phone number as a Transactional message", async () => {
    snsMock.on(PublishCommand).resolves({});

    const result = await sendChallenge(makeEvent());

    const publish = snsMock.commandCalls(PublishCommand)[0]?.args[0].input;
    expect(publish?.PhoneNumber).toBe("+14155552671");
    expect(publish?.MessageAttributes?.["AWS.SNS.SMS.SMSType"]).toEqual({
      DataType: "String",
      StringValue: "Transactional",
    });
    expect(result?.response.privateChallengeParameters.answer).toMatch(/^\d{6}$/);
    expect(publish?.Message).toContain(
      result?.response.privateChallengeParameters.answer as string,
    );
  });

  it("never exposes the code in the public challenge parameters", async () => {
    snsMock.on(PublishCommand).resolves({});

    const result = await sendChallenge(makeEvent());

    expect(Object.keys(result?.response.publicChallengeParameters ?? {})).toHaveLength(0);
  });

  it("sets an expiry on the private challenge parameters", async () => {
    snsMock.on(PublishCommand).resolves({});

    const result = await sendChallenge(makeEvent());

    expect(Number(result?.response.privateChallengeParameters.expiresAt)).toBeGreaterThan(
      Date.now(),
    );
  });

  it("generates a fresh code on a retry round, not reusing the prior one", async () => {
    snsMock.on(PublishCommand).resolves({});

    const first = await sendChallenge(makeEvent());
    const retry = await sendChallenge(
      makeEvent([{ challengeName: "CUSTOM_CHALLENGE", challengeResult: false }]),
    );

    // Not a strict guarantee (both are random 6-digit codes), but codes
    // colliding here would be a 1-in-a-million coincidence, not expected.
    expect(retry?.response.privateChallengeParameters.answer).not.toBe(
      first?.response.privateChallengeParameters.answer,
    );
    expect(snsMock.commandCalls(PublishCommand)).toHaveLength(2);
  });

  it("issues an Apple identity-token challenge, with no SMS, to a user without a phone number", async () => {
    const event = makeEvent();
    event.request.userAttributes = { email: "someone@example.com" };

    const result = await sendChallenge(event);

    expect(snsMock.commandCalls(PublishCommand)).toHaveLength(0);
    expect(result.response.privateChallengeParameters).toEqual({ kind: "APPLE_ID_TOKEN" });
    expect(result.response.challengeMetadata).toBe("APPLE_ID_TOKEN");
  });
});
