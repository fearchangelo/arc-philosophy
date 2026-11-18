import { beforeAll, describe, expect, it } from "vitest";
import { appleToken, trustTestKey } from "./apple-test-token.js";
import { otpExpiresAt } from "./otp.js";
import { isAppleTokenFor, isCorrect } from "./verify-challenge.js";

describe("isCorrect", () => {
  it("accepts a matching, unexpired code", () => {
    expect(isCorrect("123456", { answer: "123456", expiresAt: otpExpiresAt() })).toBe(true);
  });

  it("rejects a mismatched code", () => {
    expect(isCorrect("000000", { answer: "123456", expiresAt: otpExpiresAt() })).toBe(false);
  });

  it("rejects an expired code even if it matches", () => {
    expect(
      isCorrect("123456", {
        answer: "123456",
        expiresAt: otpExpiresAt(Date.now() - 10 * 60 * 1000),
      }),
    ).toBe(false);
  });

  it("rejects when the private parameters are missing (malformed/tampered session)", () => {
    expect(isCorrect("123456", {})).toBe(false);
    expect(isCorrect("123456", { answer: "123456" })).toBe(false);
    expect(isCorrect("123456", { expiresAt: otpExpiresAt() })).toBe(false);
  });
});

describe("isAppleTokenFor", () => {
  beforeAll(trustTestKey);

  it("accepts a valid Apple token for the user's email, ignoring case", async () => {
    await expect(isAppleTokenFor(appleToken(), "SOMEONE@example.com")).resolves.toBe(true);
  });

  it("rejects a valid Apple token for a different email", async () => {
    await expect(isAppleTokenFor(appleToken(), "victim@example.com")).resolves.toBe(false);
  });

  it("rejects an invalid token or a user with no email", async () => {
    await expect(isAppleTokenFor("not-a-jwt", "someone@example.com")).resolves.toBe(false);
    await expect(isAppleTokenFor(appleToken(), undefined)).resolves.toBe(false);
  });
});
