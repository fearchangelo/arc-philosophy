import { randomBytes } from "node:crypto";
import type { APIGatewayProxyEventV2, APIGatewayProxyStructuredResultV2 } from "aws-lambda";
import {
  AdminCreateUserCommand,
  AdminGetUserCommand,
  AdminSetUserPasswordCommand,
  CognitoIdentityProviderClient,
  UsernameExistsException,
  UserNotFoundException,
} from "@aws-sdk/client-cognito-identity-provider";
import { isValidE164 } from "./phone.js";
import { json } from "../http/respond.js";

const cognito = new CognitoIdentityProviderClient({});
const USER_POOL_ID = process.env.USER_POOL_ID ?? "";

// Cognito's CUSTOM_AUTH flow requires the user to already exist - unlike
// the Google sign-in path (self-service via Hosted UI), there's no
// equivalent "create on first login" built into a native Cognito flow, so
// this public (unauthenticated - see infra/lib/constructs/api.ts) endpoint
// is the bootstrap step the browser calls before starting InitiateAuth
// itself directly against Cognito. Ensures the user exists, then always
// responds the same way regardless of whether the user was just created or
// already existed, so this can't be used to enumerate registered numbers.
export async function handler(
  event: APIGatewayProxyEventV2,
): Promise<APIGatewayProxyStructuredResultV2> {
  const body = event.body ? (JSON.parse(event.body) as Record<string, unknown>) : {};
  const phoneNumber = body.phoneNumber;

  if (typeof phoneNumber !== "string" || !isValidE164(phoneNumber)) {
    return json(400, { error: "phoneNumber must be in E.164 format, e.g. +14155552671" });
  }

  try {
    await ensureUserExists(phoneNumber);
    return json(200, { ok: true });
  } catch (err) {
    console.error(err);
    return json(500, { error: "Could not start sign-in" });
  }
}

async function ensureUserExists(phoneNumber: string): Promise<void> {
  try {
    await cognito.send(new AdminGetUserCommand({ UserPoolId: USER_POOL_ID, Username: phoneNumber }));
    return; // already exists
  } catch (err) {
    if (!(err instanceof UserNotFoundException)) throw err;
  }

  try {
    await cognito.send(
      new AdminCreateUserCommand({
        UserPoolId: USER_POOL_ID,
        Username: phoneNumber,
        UserAttributes: [
          { Name: "phone_number", Value: phoneNumber },
          { Name: "phone_number_verified", Value: "true" },
        ],
        // Never emailed/texted to anyone - see the password comment below.
        MessageAction: "SUPPRESS",
      }),
    );
  } catch (err) {
    // Two concurrent first-sign-in requests for the same number is the
    // only expected way to hit this - treat it the same as "already
    // exists" rather than erroring.
    if (!(err instanceof UsernameExistsException)) throw err;
    return;
  }

  // SPEC.md's Decisions: "no password stored" - this account only ever
  // signs in via the CUSTOM_AUTH/SMS-OTP challenge (the Cognito app
  // client has no other auth flow enabled for it). Cognito's data model
  // still requires *some* password hash to exist internally, so a random
  // one is set once, immediately, as Permanent (skipping the
  // FORCE_CHANGE_PASSWORD state) - it is generated here, never returned,
  // logged, or stored anywhere outside Cognito, and no code path in this
  // system ever attempts to use it.
  await cognito.send(
    new AdminSetUserPasswordCommand({
      UserPoolId: USER_POOL_ID,
      Username: phoneNumber,
      Password: randomUnusablePassword(),
      Permanent: true,
    }),
  );
}

function randomUnusablePassword(): string {
  // Appending one of each required character class guarantees the default
  // Cognito password policy is met regardless of the random draw, without
  // needing to know/match the pool's exact policy configuration.
  return `${randomBytes(24).toString("base64url")}Aa1!`;
}
