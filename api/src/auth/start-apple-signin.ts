import { randomBytes } from "node:crypto";
import type { APIGatewayProxyEventV2, APIGatewayProxyStructuredResultV2 } from "aws-lambda";
import {
  AdminCreateUserCommand,
  AdminSetUserPasswordCommand,
  CognitoIdentityProviderClient,
  ListUsersCommand,
  UsernameExistsException,
  type UserType,
} from "@aws-sdk/client-cognito-identity-provider";
import { verifyAppleIdentityToken } from "./apple.js";
import { checkRateLimit } from "./rate-limit.js";
import { json } from "../http/respond.js";

const cognito = new CognitoIdentityProviderClient({});
const USER_POOL_ID = process.env.USER_POOL_ID ?? "";

// Signed-out callers creating accounts: bounded per source IP like phone
// sign-in's endpoint, but looser - nothing billed per request here.
const MAX_REQUESTS_PER_IP = 20;

// POST /auth/apple/start (public) - the bootstrap step for Sign in with
// Apple (see apple.ts), the same shape as start-phone-signin.ts: Cognito's
// CUSTOM_AUTH flow needs the user to exist first, so this checks the
// Apple identity token, finds the native Cognito user with that email or
// creates one, and returns the email to use as USERNAME. The app then
// runs InitiateAuth/RespondToAuthChallenge itself, answering with the
// same token (verify-challenge.ts checks it again - this endpoint's
// answer alone signs nobody in).
//
// The account is keyed by the Apple email, so someone who already signed
// up with email+password using the address their Apple ID shares lands in
// that same account. A Google-federated account is a separate Cognito
// user (Google_...), never matched here: those stay Google sign-ins.
export async function handler(
  event: APIGatewayProxyEventV2,
): Promise<APIGatewayProxyStructuredResultV2> {
  let body: Record<string, unknown> = {};
  try {
    body = event.body ? (JSON.parse(event.body) as Record<string, unknown>) : {};
  } catch {
    return json(400, { error: "Invalid JSON" });
  }
  const { identityToken, givenName, familyName } = body;
  if (typeof identityToken !== "string" || !identityToken) {
    return json(400, { error: "identityToken is required" });
  }

  const sourceIp = event.requestContext.http.sourceIp || "unknown";
  if (!(await checkRateLimit(`apple-ip#${sourceIp}`, MAX_REQUESTS_PER_IP))) {
    return json(429, {
      error: "Too many sign-in attempts. Please wait a few minutes and try again.",
    });
  }

  let email: string;
  try {
    ({ email } = await verifyAppleIdentityToken(identityToken));
  } catch (err) {
    console.warn("Rejected Apple identity token", err);
    return json(401, { error: "Apple sign-in could not be verified" });
  }

  try {
    const existing = await findNativeUser(email);
    if (existing) {
      // An email+password sign-up that was never confirmed: whoever made
      // it may not own the address, so don't hand Apple's (verified)
      // owner an account someone else holds the password to.
      if (attr(existing, "email_verified") !== "true") {
        return json(409, {
          error:
            "An unconfirmed account already uses this email. Sign in with email to finish setting it up.",
        });
      }
      return json(200, { username: email });
    }
    await createUser(email, nameOrUndefined(givenName), nameOrUndefined(familyName));
    return json(200, { username: email });
  } catch (err) {
    console.error(err);
    return json(500, { error: "Could not start sign-in" });
  }
}

function attr(user: UserType, name: string): string | undefined {
  return user.Attributes?.find((a) => a.Name === name)?.Value;
}

function nameOrUndefined(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim().slice(0, 100);
  return trimmed || undefined;
}

// Native (email-alias) users only - ListUsers by email also returns
// Google-federated users with that email, which CUSTOM_AUTH can't sign
// in as.
async function findNativeUser(email: string): Promise<UserType | undefined> {
  const result = await cognito.send(
    new ListUsersCommand({
      UserPoolId: USER_POOL_ID,
      Filter: `email = "${email.replace(/["\\]/g, "")}"`,
    }),
  );
  return result.Users?.find((u) => u.UserStatus !== "EXTERNAL_PROVIDER");
}

async function createUser(email: string, givenName?: string, familyName?: string): Promise<void> {
  try {
    await cognito.send(
      new AdminCreateUserCommand({
        UserPoolId: USER_POOL_ID,
        Username: email,
        UserAttributes: [
          { Name: "email", Value: email },
          { Name: "email_verified", Value: "true" },
          ...(givenName ? [{ Name: "given_name", Value: givenName }] : []),
          ...(familyName ? [{ Name: "family_name", Value: familyName }] : []),
        ],
        MessageAction: "SUPPRESS",
      }),
    );
  } catch (err) {
    // Two first sign-ins racing: the other one created it - fine.
    if (err instanceof UsernameExistsException) return;
    throw err;
  }
  // Same reason as start-phone-signin.ts: Cognito needs some password to
  // move the user out of FORCE_CHANGE_PASSWORD. Random, never stored or
  // returned; the account signs in with Apple (or a password reset by
  // email, if the address is a real one).
  await cognito.send(
    new AdminSetUserPasswordCommand({
      UserPoolId: USER_POOL_ID,
      Username: email,
      Password: `${randomBytes(24).toString("base64url")}Aa1!`,
      Permanent: true,
    }),
  );
}
