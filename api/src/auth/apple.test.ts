import { beforeAll, describe, expect, it } from "vitest";
import { verifyAppleIdentityToken } from "./apple.js";
import { appleToken, trustTestKey } from "./apple-test-token.js";

beforeAll(trustTestKey);

describe("verifyAppleIdentityToken", () => {
  it("returns the sub and lower-cased email of a valid token", async () => {
    await expect(verifyAppleIdentityToken(appleToken())).resolves.toEqual({
      sub: "001234.abcdef.1234",
      email: "someone@example.com",
    });
  });

  it("accepts email_verified as a boolean too", async () => {
    await expect(
      verifyAppleIdentityToken(appleToken({ email_verified: true })),
    ).resolves.toMatchObject({ email: "someone@example.com" });
  });

  it("rejects a token for another app", async () => {
    await expect(verifyAppleIdentityToken(appleToken({ aud: "com.other.app" }))).rejects.toThrow();
  });

  it("rejects a token from another issuer", async () => {
    await expect(
      verifyAppleIdentityToken(appleToken({ iss: "https://evil.example" })),
    ).rejects.toThrow();
  });

  it("rejects an expired token", async () => {
    const past = Math.floor(Date.now() / 1000) - 3600;
    await expect(
      verifyAppleIdentityToken(appleToken({ iat: past - 600, exp: past })),
    ).rejects.toThrow();
  });

  it("rejects a tampered token", async () => {
    const [header, , signature] = appleToken().split(".");
    const forged = Buffer.from(
      JSON.stringify({ iss: "https://appleid.apple.com", email: "victim@example.com" }),
    ).toString("base64url");
    await expect(verifyAppleIdentityToken(`${header}.${forged}.${signature}`)).rejects.toThrow();
  });

  it("rejects a token without a verified email", async () => {
    await expect(verifyAppleIdentityToken(appleToken({ email: undefined }))).rejects.toThrow();
    await expect(
      verifyAppleIdentityToken(appleToken({ email_verified: "false" })),
    ).rejects.toThrow();
  });
});
