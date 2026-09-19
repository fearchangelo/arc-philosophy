import type { VerifyAuthChallengeResponseTriggerHandler } from "aws-lambda";
import { isOtpExpired } from "./otp.js";

// Cognito's VerifyAuthChallengeResponse trigger. Pure comparison - no AWS
// SDK calls - so `isCorrect` is directly unit-testable.
export function isCorrect(
  submitted: string,
  privateChallengeParameters: { answer?: string; expiresAt?: string },
): boolean {
  const { answer, expiresAt } = privateChallengeParameters;
  if (!answer || !expiresAt) return false;
  if (isOtpExpired(expiresAt)) return false;
  return submitted === answer;
}

export const handler: VerifyAuthChallengeResponseTriggerHandler = async (event) => {
  event.response.answerCorrect = isCorrect(
    event.request.challengeAnswer,
    event.request.privateChallengeParameters,
  );
  return event;
};
