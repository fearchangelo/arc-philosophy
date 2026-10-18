import { describe, expect, it } from "vitest";
import { otpExpiresAt } from "./otp.js";
import { isCorrect } from "./verify-challenge.js";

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
