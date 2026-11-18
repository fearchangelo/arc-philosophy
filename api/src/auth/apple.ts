import { JwtVerifier } from "aws-jwt-verify";

// Sign in with Apple, iOS app only (App Store guideline 4.8: an app that
// offers Google sign-in must also offer a login that can hide the user's
// email - Sign in with Apple is the one Apple names). The app asks iOS
// for an Apple identity token (mobile/ios/App/App/AppleSignInPlugin.swift)
// and that token is the proof of identity everywhere server-side:
// start-apple-signin.ts checks it before finding/creating the Cognito
// user, and the CUSTOM_AUTH triggers (create-/verify-challenge.ts) check
// it again as the challenge answer before Cognito issues tokens. No
// Services ID or Sign in with Apple key is needed for this native flow -
// only the App ID's Sign in with Apple capability.
//
// The token's audience is the app's bundle ID (mobile/capacitor.config.ts's
// appId), its issuer Apple, and it's RS256-signed with a key from Apple's
// public JWKS.
export const APPLE_ISSUER = "https://appleid.apple.com";
export const APPLE_AUDIENCE = "club.practicalphilosophy.app";

export const appleVerifier = JwtVerifier.create({
  issuer: APPLE_ISSUER,
  audience: APPLE_AUDIENCE,
  jwksUri: "https://appleid.apple.com/auth/keys",
});

export interface AppleIdentity {
  /** Apple's stable user id for this app. */
  sub: string;
  /** Lower-cased. A ...@privaterelay.appleid.com address when the user hid theirs. */
  email: string;
}

// Signature, issuer, audience and expiry (aws-jwt-verify), then the claims
// this app relies on: an email Apple has verified. Apple always includes
// the email when the app asked for that scope, on every sign-in - not just
// the first, unlike the name. Throws on anything else.
export async function verifyAppleIdentityToken(token: string): Promise<AppleIdentity> {
  const payload = await appleVerifier.verify(token);
  const email = typeof payload.email === "string" ? payload.email.trim().toLowerCase() : "";
  const verified = payload.email_verified === true || payload.email_verified === "true";
  if (!payload.sub || !email || !verified) {
    throw new Error("Apple identity token has no verified email");
  }
  return { sub: payload.sub, email };
}
