import { randomBytes, randomUUID } from "node:crypto";
import type { APIGatewayProxyEventV2, APIGatewayProxyStructuredResultV2 } from "aws-lambda";
import {
  AdminCreateUserCommand,
  AdminSetUserPasswordCommand,
  CognitoIdentityProviderClient,
  ListUsersCommand,
  UsernameExistsException,
} from "@aws-sdk/client-cognito-identity-provider";
import { isValidE164 } from "./phone.js";
import { checkRateLimit } from "./rate-limit.js";
import { json } from "../http/respond.js";

const cognito = new CognitoIdentityProviderClient({});
const USER_POOL_ID = process.env.USER_POOL_ID ?? "";

// DISABLED: phone sign-in is switched off for now. While
// PHONE_SIGNIN_ENABLED (set in infra/lib/constructs/api.ts) isn't "true",
// this endpoint returns 503 before doing anything - see the kill switch at
// the top of `handler`.
//
// This endpoint runs immediately before the browser calls Cognito's
// InitiateAuth directly (which is what actually triggers an SMS send via
// CreateAuthChallenge - see that file) - in the app's own flow, there is
// no way to reach InitiateAuth for a given phone number without hitting
// this endpoint first to learn its Cognito username. Bounding requests
// here is therefore the effective place to cap SMS cost from abuse (see
// docs/PLAN.md's Open Questions, which flagged this as unresolved).
// Per-phone-number: nobody's real number should need more than a
// handful of codes in 15 minutes. Per-source-IP: looser, since NAT/
// shared IPs are common, but still bounds one attacker spraying codes at
// many different numbers.
const MAX_REQUESTS_PER_PHONE = 3;
const MAX_REQUESTS_PER_IP = 10;

// Cognito's CUSTOM_AUTH flow requires the user to already exist - unlike
// the Google sign-in path (self-service via Hosted UI), there's no
// equivalent "create on first login" built into a native Cognito flow, so
// this public (unauthenticated - see infra/lib/constructs/api.ts) endpoint
// is the bootstrap step the browser calls before starting InitiateAuth
// itself directly against Cognito.
//
// The "username" this returns is an email-*shaped* placeholder
// ("<uuid>@phone.invalid"), NOT the phone number and NOT Cognito's own
// internal Username either. Three things confirmed empirically against
// the real deployed pool (auth.ts's UserPool has UsernameAttributes:
// ["email"], from signInAliases.email - an *immutable* CloudFormation
// property):
//   1. AdminCreateUser rejects any Username that isn't email-shaped - "a
//      phone number, or even a plain UUID, both get "Username should be
//      an email".
//   2. Cognito doesn't keep that supplied value as its own internal
//      Username anyway - it stores it as the `email` attribute/alias and
//      auto-assigns an unrelated, opaque sub-shaped Username instead
//      (visible via AdminGetUser).
//   3. The PUBLIC (unauthenticated) InitiateAuth/RespondToAuthChallenge
//      APIs only accept the email ALIAS as USERNAME, not that internal
//      Cognito-assigned one - passing the real internal Username 400s
//      with UserNotFoundException, while the alias succeeds. (The Admin*
//      APIs are more lenient and accept either form - that asymmetry is
//      what made this take three attempts to pin down.)
// Net effect: the placeholder email this function generates IS the
// correct, stable "username" for the whole CUSTOM_AUTH dance - it's
// never resolved to Cognito's internal Username at any point here.
//
// Changing UsernameAttributes to natively allow phone-shaped usernames
// would force-replace the entire User Pool (deleting every existing
// account, Google-linked ones included), so phone_number is stored as a
// plain attribute and looked up via ListUsers instead - the same pattern
// admin/users-repo.ts's findUserByEmail already uses for email. This does
// mean phone_number isn't enforced unique by Cognito itself (only
// UsernameAttributes/AliasAttributes attributes get that guarantee) - two
// truly concurrent first-sign-in requests for the same number could each
// see "no existing user" and create two accounts; narrow enough in
// practice to accept rather than force that pool replacement.
export async function handler(
  event: APIGatewayProxyEventV2,
): Promise<APIGatewayProxyStructuredResultV2> {
  // Kill switch (infra/lib/constructs/api.ts sets it) - phone sign-in is
  // turned off for now; the web app hides it too (phone-auth.ts's
  // PHONE_SIGNIN_ENABLED). Read per request so tests can flip it.
  // Checked first, before any Cognito/DynamoDB call, so nothing billed
  // (no user creation, no SMS) happens while it's off.
  if (process.env.PHONE_SIGNIN_ENABLED !== "true") {
    return json(503, { message: "Phone sign-in is currently unavailable." });
  }
  const body = event.body ? (JSON.parse(event.body) as Record<string, unknown>) : {};
  const phoneNumber = body.phoneNumber;

  if (typeof phoneNumber !== "string" || !isValidE164(phoneNumber)) {
    return json(400, { error: "phoneNumber must be in E.164 format, e.g. +14155552671" });
  }

  const sourceIp = event.requestContext.http.sourceIp || "unknown";
  const [phoneOk, ipOk] = await Promise.all([
    checkRateLimit(`phone#${phoneNumber}`, MAX_REQUESTS_PER_PHONE),
    checkRateLimit(`ip#${sourceIp}`, MAX_REQUESTS_PER_IP),
  ]);
  if (!phoneOk || !ipOk) {
    return json(429, {
      error: "Too many sign-in attempts. Please wait a few minutes and try again.",
    });
  }

  try {
    const username = await ensureUserExists(phoneNumber);
    return json(200, { username });
  } catch (err) {
    console.error(err);
    return json(500, { error: "Could not start sign-in" });
  }
}

// Returns the email-alias "username" (see header comment) for an existing
// user matching this phone number, found via their phone_number attribute
// - never via Cognito's own internal Username, which the public
// InitiateAuth call this bootstraps for can't actually use.
async function findLoginUsernameByPhone(phoneNumber: string): Promise<string | undefined> {
  const result = await cognito.send(
    new ListUsersCommand({
      UserPoolId: USER_POOL_ID,
      Filter: `phone_number = "${phoneNumber}"`,
      Limit: 1,
    }),
  );
  return result.Users?.[0]?.Attributes?.find((a) => a.Name === "email")?.Value;
}

async function ensureUserExists(phoneNumber: string): Promise<string> {
  const existing = await findLoginUsernameByPhone(phoneNumber);
  if (existing) return existing;

  const placeholderEmail = `${randomUUID()}@phone.invalid`;
  try {
    await cognito.send(
      new AdminCreateUserCommand({
        UserPoolId: USER_POOL_ID,
        Username: placeholderEmail,
        UserAttributes: [
          { Name: "phone_number", Value: phoneNumber },
          { Name: "phone_number_verified", Value: "true" },
        ],
        // Never emailed/texted to anyone - see the password comment below.
        MessageAction: "SUPPRESS",
      }),
    );
  } catch (err) {
    // A random UUID colliding with an existing Username is astronomically
    // unlikely - this is here for the same concurrent-first-sign-in race
    // this function's header comment describes, re-resolved by phone
    // number rather than assumed.
    if (!(err instanceof UsernameExistsException)) throw err;
    const raced = await findLoginUsernameByPhone(phoneNumber);
    if (raced) return raced;
    throw err;
  }

  // SPEC.md's Decisions: "no password stored" - this account only ever
  // signs in via the CUSTOM_AUTH/SMS-OTP challenge (the Cognito app
  // client has no other auth flow enabled for it). Cognito's data model
  // still requires *some* password hash to exist internally, so a random
  // one is set once, immediately, as Permanent (skipping the
  // FORCE_CHANGE_PASSWORD state) - it is generated here, never returned,
  // logged, or stored anywhere outside Cognito, and no code path in this
  // system ever attempts to use it. The Admin* APIs accept either the
  // alias or Cognito's internal Username - placeholderEmail (the exact
  // value AdminCreateUser was just called with) works fine here.
  await cognito.send(
    new AdminSetUserPasswordCommand({
      UserPoolId: USER_POOL_ID,
      Username: placeholderEmail,
      Password: randomUnusablePassword(),
      Permanent: true,
    }),
  );
  return placeholderEmail;
}

function randomUnusablePassword(): string {
  // Appending one of each required character class guarantees the default
  // Cognito password policy is met regardless of the random draw, without
  // needing to know/match the pool's exact policy configuration.
  return `${randomBytes(24).toString("base64url")}Aa1!`;
}
