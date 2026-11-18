import { generateKeyPairSync, sign } from "node:crypto";
import type { Jwk } from "aws-jwt-verify/jwk";
import { APPLE_AUDIENCE, APPLE_ISSUER, appleVerifier } from "./apple.js";

// Test-only: signs Apple-shaped identity tokens with a throwaway key and
// loads its public half into apple.ts's verifier, so tests exercise the
// real signature/claim checks without reaching appleid.apple.com.
const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const KID = "test-key";

export function trustTestKey(): void {
  const jwk = { ...publicKey.export({ format: "jwk" }), kid: KID, alg: "RS256", use: "sig" };
  appleVerifier.cacheJwks({ keys: [jwk as Jwk] });
}

const b64 = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");

export function appleToken(claims: Record<string, unknown> = {}): string {
  const now = Math.floor(Date.now() / 1000);
  const header = b64({ alg: "RS256", kid: KID, typ: "JWT" });
  const payload = b64({
    iss: APPLE_ISSUER,
    aud: APPLE_AUDIENCE,
    iat: now,
    exp: now + 600,
    sub: "001234.abcdef.1234",
    email: "Someone@Example.com",
    email_verified: "true",
    ...claims,
  });
  const signature = sign("RSA-SHA256", Buffer.from(`${header}.${payload}`), privateKey);
  return `${header}.${payload}.${signature.toString("base64url")}`;
}
