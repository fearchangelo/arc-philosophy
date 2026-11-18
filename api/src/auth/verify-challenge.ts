import type { VerifyAuthChallengeResponseTriggerHandler } from "aws-lambda";
import { verifyAppleIdentityToken } from "./apple.js";
import { isOtpExpired } from "./otp.js";

// Cognito's VerifyAuthChallengeResponse trigger, for both CUSTOM_AUTH
// sign-ins: phone sign-in's SMS code (DISABLED for now - see otp.ts's
// header comment) and Sign in with Apple's identity token (apple.ts),
// told apart by what create-challenge.ts put in the private parameters.

// Phone: pure comparison - no AWS SDK calls - so directly unit-testable.
export function isCorrect(
  submitted: string,
  privateChallengeParameters: { answer?: string; expiresAt?: string },
): boolean {
  const { answer, expiresAt } = privateChallengeParameters;
  if (!answer || !expiresAt) return false;
  if (isOtpExpired(expiresAt)) return false;
  return submitted === answer;
}

// Apple: the answer must be a valid Apple identity token for this app
// whose verified email is this Cognito user's email.
export async function isAppleTokenFor(
  token: string,
  userEmail: string | undefined,
): Promise<boolean> {
  if (!userEmail) return false;
  try {
    const { email } = await verifyAppleIdentityToken(token);
    return email === userEmail.trim().toLowerCase();
  } catch (err) {
    console.warn("Rejected Apple identity token", err);
    return false;
  }
}

export const handler: VerifyAuthChallengeResponseTriggerHandler = async (event) => {
  const params = event.request.privateChallengeParameters;
  event.response.answerCorrect =
    params.kind === "APPLE_ID_TOKEN"
      ? await isAppleTokenFor(event.request.challengeAnswer, event.request.userAttributes.email)
      : isCorrect(event.request.challengeAnswer, params);
  return event;
};
