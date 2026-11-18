import type {
  CreateAuthChallengeTriggerEvent,
  CreateAuthChallengeTriggerHandler,
} from "aws-lambda";
import { PublishCommand, SNSClient } from "@aws-sdk/client-sns";
import { generateOtp, otpExpiresAt } from "./otp.js";

const sns = new SNSClient({});

// Serves phone sign-in (DISABLED for now - PHONE_SIGNIN_ENABLED, see
// otp.ts's header comment) and Sign in with Apple (apple.ts).
//
// Cognito's CreateAuthChallenge trigger - runs once per challenge round
// (including retries after a wrong answer: Cognito does NOT remember this
// round's privateChallengeParameters on the next round, so a fresh code
// must be generated and sent every time, not just on the first attempt).
// Exported with a concrete (non-union) return type so tests can call it
// directly without fighting the generic Lambda `Handler` type's
// `void | Promise<T>` signature - see `handler` below for the actual
// trigger entrypoint.
export async function sendChallenge(
  event: CreateAuthChallengeTriggerEvent,
): Promise<CreateAuthChallengeTriggerEvent> {
  // Sign in with Apple users (start-apple-signin.ts) have no phone number:
  // their challenge is answered with an Apple identity token, which
  // verify-challenge.ts checks - nothing to send. Phone users always have
  // one (start-phone-signin.ts creates them with it).
  if (!event.request.userAttributes.phone_number) {
    event.response.publicChallengeParameters = { kind: "APPLE_ID_TOKEN" };
    event.response.privateChallengeParameters = { kind: "APPLE_ID_TOKEN" };
    event.response.challengeMetadata = "APPLE_ID_TOKEN";
    return event;
  }

  const otp = generateOtp();
  const phoneNumber = event.request.userAttributes.phone_number;

  await sns.send(
    new PublishCommand({
      PhoneNumber: phoneNumber,
      Message: `Your Practical Philosophy sign-in code is ${otp}`,
      MessageAttributes: {
        "AWS.SNS.SMS.SMSType": { DataType: "String", StringValue: "Transactional" },
      },
    }),
  );

  event.response.publicChallengeParameters = {};
  event.response.privateChallengeParameters = { answer: otp, expiresAt: otpExpiresAt() };
  event.response.challengeMetadata = "PHONE_OTP";

  return event;
}

export const handler: CreateAuthChallengeTriggerHandler = (event) => sendChallenge(event);
