import { config } from "./config";
import { storeTokens } from "./auth";

// Email + password sign-up/sign-in (App Notes: "Google sign-in and email
// sign-in") - SignUp/ConfirmSignUp/InitiateAuth/ForgotPassword are all
// unauthenticated Cognito APIs designed to be called straight from a
// public client with no AWS credentials, same as phone-auth.ts's
// cognitoRequest (duplicated here rather than shared, since importing
// from phone-auth.ts would pull in a misleading dependency between two
// otherwise-independent sign-in methods).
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

// Creates the Cognito user and triggers its verification-code email
// (autoVerify: email on the User Pool - infra/lib/constructs/auth.ts).
// Email itself is the Cognito Username here, unlike phone sign-in's
// synthetic UUID Username (that one exists because Cognito's
// UsernameAttributes requires an email-shaped Username even for a
// phone-only account - a real email account doesn't need the workaround).
export async function signUp(email: string, password: string): Promise<void> {
  await cognitoRequest("SignUp", {
    ClientId: config.userPoolClientId,
    Username: email,
    Password: password,
    UserAttributes: [{ Name: "email", Value: email }],
  });
}

export async function confirmSignUp(email: string, code: string): Promise<void> {
  await cognitoRequest("ConfirmSignUp", {
    ClientId: config.userPoolClientId,
    Username: email,
    ConfirmationCode: code,
  });
}

export async function resendConfirmationCode(email: string): Promise<void> {
  await cognitoRequest("ResendConfirmationCode", {
    ClientId: config.userPoolClientId,
    Username: email,
  });
}

// USER_PASSWORD_AUTH sends the password to Cognito directly (over TLS) in
// exchange for tokens - simpler than SRP's challenge-response dance, which
// needs a full client-side SRP-6a implementation this app has no other
// reason to carry. AWS documents USER_PASSWORD_AUTH as the supported
// alternative for exactly this "no extra crypto library" case.
export async function signIn(email: string, password: string): Promise<void> {
  const result = await cognitoRequest<{
    AuthenticationResult?: { IdToken: string; AccessToken: string; RefreshToken?: string };
  }>("InitiateAuth", {
    AuthFlow: "USER_PASSWORD_AUTH",
    ClientId: config.userPoolClientId,
    AuthParameters: { USERNAME: email, PASSWORD: password },
  });
  if (!result.AuthenticationResult) throw new Error("Unexpected response from sign-in");
  storeTokens(
    result.AuthenticationResult.IdToken,
    result.AuthenticationResult.AccessToken,
    result.AuthenticationResult.RefreshToken,
  );
}

export async function forgotPassword(email: string): Promise<void> {
  await cognitoRequest("ForgotPassword", {
    ClientId: config.userPoolClientId,
    Username: email,
  });
}

export async function confirmForgotPassword(
  email: string,
  code: string,
  newPassword: string,
): Promise<void> {
  await cognitoRequest("ConfirmForgotPassword", {
    ClientId: config.userPoolClientId,
    Username: email,
    ConfirmationCode: code,
    Password: newPassword,
  });
}
