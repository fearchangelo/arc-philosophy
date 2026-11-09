import { randomInt } from "node:crypto";

// Phone+SMS-OTP sign-in (SPEC.md's Users & Access Control: "no password
// stored") is implemented as a Cognito custom authentication challenge -
// see define-challenge.ts/create-challenge.ts/verify-challenge.ts. This
// file holds the pure, non-AWS-SDK logic so it's trivially unit-testable.
//
// DISABLED: phone sign-in is switched off for now (PHONE_SIGNIN_ENABLED -
// see start-phone-signin.ts and web/src/lib/phone-auth.ts). Everything in
// this folder is kept, tested and deployed, but the app never starts the
// flow while the flag is off.

export const OTP_LENGTH = 6;
export const OTP_TTL_MS = 5 * 60 * 1000; // 5 minutes
export const MAX_ATTEMPTS = 3;

// crypto.randomInt (CSPRNG), not Math.random - this code is the entire
// authentication factor, so it needs to be unguessable.
export function generateOtp(): string {
  return String(randomInt(0, 10 ** OTP_LENGTH)).padStart(OTP_LENGTH, "0");
}

export function otpExpiresAt(now = Date.now()): string {
  return String(now + OTP_TTL_MS);
}

export function isOtpExpired(expiresAt: string, now = Date.now()): boolean {
  return now > Number(expiresAt);
}
