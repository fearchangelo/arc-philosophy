import { config } from "./config";
import { storeTokens } from "./auth";

// Phone + SMS-OTP sign-in (SPEC.md's Users & Access Control: "no password
// stored") - a Cognito CUSTOM_AUTH challenge (api/src/auth/). InitiateAuth
// and RespondToAuthChallenge are unauthenticated Cognito APIs designed to
// be called straight from a public client with no AWS credentials (the
// same way the Hosted UI's token endpoint works in auth.ts) - no SDK
// needed, just its plain JSON-over-HTTPS protocol.
//
// DISABLED: phone sign-in is turned off for now - Login.tsx hides its button and
// App.tsx redirects /login/phone back to /login. The API refuses it too
// (api/src/auth/start-phone-signin.ts, via PHONE_SIGNIN_ENABLED in
// infra/lib/constructs/api.ts) - flip both to turn it back on.
export const PHONE_SIGNIN_ENABLED = false;

const cognitoEndpoint = () => `https://cognito-idp.${config.region}.amazonaws.com/`;

async function cognitoRequest<T>(target: string, body: unknown): Promise<T> {
  const response = await fetch(cognitoEndpoint(), {
    method: "POST",
    headers: {
      "content-type": "application/x-amz-json-1.1",
      "x-amz-target": `AWSCognitoIdentityProviderService.${target}`,
    },
    body: JSON.stringify(body),
  });
  const data = (await response.json()) as T & { message?: string; __type?: string };
  if (!response.ok) {
    throw new Error(data.message ?? data.__type ?? `Request failed: ${response.status}`);
  }
  return data;
}

// Step 1 - ensures the Cognito user exists (our own API; see
// api/src/auth/start-phone-signin.ts for why this step exists at all) and
// returns the Cognito Username to use for it - a random UUID, NOT the
// phone number (see that file's header comment for why: the User Pool's
// UsernameAttributes require an email-shaped Username, so a synthetic one
// is used instead and phone_number is looked up as a plain attribute).
export async function requestOtp(phoneNumber: string): Promise<{ username: string }> {
  const response = await fetch(`${config.apiUrl}/auth/phone/start`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ phoneNumber }),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error((body as { error?: string }).error ?? "Could not send code");
  }
  return body as { username: string };
}

// Step 2 - starts the CUSTOM_AUTH dance, which triggers Cognito's
// CreateAuthChallenge (sends the SMS) as a side effect.
export async function initiateCustomAuth(username: string): Promise<{ session: string }> {
  const result = await cognitoRequest<{ Session: string }>("InitiateAuth", {
    AuthFlow: "CUSTOM_AUTH",
    ClientId: config.userPoolClientId,
    AuthParameters: { USERNAME: username },
  });
  return { session: result.Session };
}

export type VerifyOtpResult = { status: "success" } | { status: "retry"; session: string };

// Step 3 - submits the code the user received by SMS. A wrong code with
// attempts remaining comes back as an ordinary (non-error) response with a
// fresh Session and the same CUSTOM_CHALLENGE name - see
// api/src/auth/define-challenge.ts. Once attempts are exhausted, Cognito
// itself raises NotAuthorizedException, which surfaces here as a thrown
// Error (via cognitoRequest above) rather than a "retry" result.
export async function verifyOtp(
  username: string,
  session: string,
  code: string,
): Promise<VerifyOtpResult> {
  const result = await cognitoRequest<{
    ChallengeName?: string;
    Session?: string;
    AuthenticationResult?: { IdToken: string; AccessToken: string; RefreshToken?: string };
  }>("RespondToAuthChallenge", {
    ChallengeName: "CUSTOM_CHALLENGE",
    ClientId: config.userPoolClientId,
    Session: session,
    ChallengeResponses: { USERNAME: username, ANSWER: code },
  });

  if (result.AuthenticationResult) {
    storeTokens(
      result.AuthenticationResult.IdToken,
      result.AuthenticationResult.AccessToken,
      result.AuthenticationResult.RefreshToken,
    );
    return { status: "success" };
  }
  if (result.ChallengeName === "CUSTOM_CHALLENGE" && result.Session) {
    return { status: "retry", session: result.Session };
  }
  throw new Error("Unexpected response from sign-in");
}
