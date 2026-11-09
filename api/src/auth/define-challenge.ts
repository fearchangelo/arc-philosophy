import type {
  DefineAuthChallengeTriggerEvent,
  DefineAuthChallengeTriggerHandler,
} from "aws-lambda";
import { MAX_ATTEMPTS } from "./otp.js";

// Part of phone sign-in, which is DISABLED for now (PHONE_SIGNIN_ENABLED -
// see otp.ts's header comment).
//
// Cognito's DefineAuthChallenge trigger - decides what happens next in the
// custom-auth dance based on `event.request.session` (the history of
// challenges issued so far this attempt, oldest first). No AWS SDK calls,
// so `decide` is pure and directly unit-testable; `handler` just plugs it
// into the trigger's event/response shape.
export function decide(
  session: DefineAuthChallengeTriggerEvent["request"]["session"],
): Pick<
  DefineAuthChallengeTriggerEvent["response"],
  "challengeName" | "issueTokens" | "failAuthentication"
> {
  const last = session.at(-1);

  if (!last) {
    // First attempt - issue the OTP challenge.
    return { challengeName: "CUSTOM_CHALLENGE", issueTokens: false, failAuthentication: false };
  }

  if (last.challengeResult === true) {
    return { issueTokens: true, failAuthentication: false };
  }

  if (session.length >= MAX_ATTEMPTS) {
    return { issueTokens: false, failAuthentication: true };
  }

  // Wrong code, attempts remain - issue a fresh challenge (create-
  // challenge.ts sends a new code each time; see its header comment for why
  // the old one can't simply be retried).
  return { challengeName: "CUSTOM_CHALLENGE", issueTokens: false, failAuthentication: false };
}

export const handler: DefineAuthChallengeTriggerHandler = async (event) => {
  Object.assign(event.response, decide(event.request.session));
  return event;
};
