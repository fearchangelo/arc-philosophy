import { registerPlugin } from "@capacitor/core";
import { config } from "./config";
import { storeTokens } from "./auth";
import { nativePlatform } from "./platform";

// Sign in with Apple - iOS app only. App Store guideline 4.8 requires it
// (or an equivalent) next to Google sign-in; the web app and Android
// don't offer it. iOS's own Apple ID sheet (mobile/ios/App/App/
// AppleSignInPlugin.swift) returns an identity token, our API finds or
// creates the matching Cognito user (api/src/auth/start-apple-signin.ts),
// and that same token answers Cognito's CUSTOM_AUTH challenge
// (api/src/auth/verify-challenge.ts) - the same unauthenticated Cognito
// calls phone-auth.ts makes, no Hosted UI round trip.
export const APPLE_SIGNIN_AVAILABLE = nativePlatform === "ios";

interface AppleCredential {
  identityToken: string;
  givenName?: string;
  familyName?: string;
}

const AppleSignIn = registerPlugin<{ authorize(): Promise<AppleCredential> }>("AppleSignIn");

// The user closed the Apple sheet - not an error worth showing.
export class AppleSignInCanceled extends Error {}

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

export async function signInWithApple(): Promise<void> {
  let credential: AppleCredential;
  try {
    credential = await AppleSignIn.authorize();
  } catch (err) {
    if ((err as { code?: string }).code === "CANCELED") throw new AppleSignInCanceled();
    throw err;
  }

  // Apple only shares the name on the very first authorization, so it's
  // passed along for the account being created then.
  const response = await fetch(`${config.apiUrl}/auth/apple/start`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(credential),
  });
  const body = (await response.json().catch(() => ({}))) as { username?: string; error?: string };
  if (!response.ok || !body.username) {
    throw new Error(body.error ?? "Could not start sign-in");
  }

  const started = await cognitoRequest<{ Session: string }>("InitiateAuth", {
    AuthFlow: "CUSTOM_AUTH",
    ClientId: config.userPoolClientId,
    AuthParameters: { USERNAME: body.username },
  });
  const result = await cognitoRequest<{
    AuthenticationResult?: { IdToken: string; AccessToken: string; RefreshToken?: string };
  }>("RespondToAuthChallenge", {
    ChallengeName: "CUSTOM_CHALLENGE",
    ClientId: config.userPoolClientId,
    Session: started.Session,
    ChallengeResponses: { USERNAME: body.username, ANSWER: credential.identityToken },
  });
  if (!result.AuthenticationResult) throw new Error("Apple sign-in could not be verified");
  storeTokens(
    result.AuthenticationResult.IdToken,
    result.AuthenticationResult.AccessToken,
    result.AuthenticationResult.RefreshToken,
  );
}
