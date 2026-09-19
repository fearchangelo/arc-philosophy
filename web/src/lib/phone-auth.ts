import { config } from "./config";
import { storeTokens } from "./auth";

// Phone + SMS-OTP sign-in (SPEC.md's Users & Access Control: "no password
// stored") - a Cognito CUSTOM_AUTH challenge (api/src/auth/). InitiateAuth
// and RespondToAuthChallenge are unauthenticated Cognito APIs designed to
// be called straight from a public client with no AWS credentials (the
// same way the Hosted UI's token endpoint works in auth.ts) - no SDK
// needed, just its plain JSON-over-HTTPS protocol.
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
// api/src/auth/start-phone-signin.ts for why this step exists at all).
export async function requestOtp(phoneNumber: string): Promise<void> {
  const response = await fetch(`${config.apiUrl}/auth/phone/start`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ phoneNumber }),
  });
  if (!response.ok) {
    const body = await response.json().catch(() => ({ error: response.statusText }));
    throw new Error((body as { error?: string }).error ?? "Could not send code");
  }
}

// Step 2 - starts the CUSTOM_AUTH dance, which triggers Cognito's
// CreateAuthChallenge (sends the SMS) as a side effect.
export async function initiateCustomAuth(phoneNumber: string): Promise<{ session: string }> {
  const result = await cognitoRequest<{ Session: string }>("InitiateAuth", {
    AuthFlow: "CUSTOM_AUTH",
    ClientId: config.userPoolClientId,
    AuthParameters: { USERNAME: phoneNumber },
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
  phoneNumber: string,
  session: string,
  code: string,
): Promise<VerifyOtpResult> {
  const result = await cognitoRequest<{
    ChallengeName?: string;
    Session?: string;
    AuthenticationResult?: { IdToken: string; AccessToken: string };
  }>("RespondToAuthChallenge", {
    ChallengeName: "CUSTOM_CHALLENGE",
    ClientId: config.userPoolClientId,
    Session: session,
    ChallengeResponses: { USERNAME: phoneNumber, ANSWER: code },
  });

  if (result.AuthenticationResult) {
    storeTokens(result.AuthenticationResult.IdToken, result.AuthenticationResult.AccessToken);
    return { status: "success" };
  }
  if (result.ChallengeName === "CUSTOM_CHALLENGE" && result.Session) {
    return { status: "retry", session: result.Session };
  }
  throw new Error("Unexpected response from sign-in");
}
