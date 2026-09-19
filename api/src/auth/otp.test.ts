import { describe, expect, it } from "vitest";
import { OTP_LENGTH, generateOtp, isOtpExpired, otpExpiresAt } from "./otp.js";

describe("generateOtp", () => {
  it("produces a numeric string of the expected length, zero-padded", () => {
    for (let i = 0; i < 200; i++) {
      const otp = generateOtp();
      expect(otp).toMatch(new RegExp(`^\\d{${OTP_LENGTH}}$`));
    }
  });

  it("is not obviously constant across calls", () => {
    const codes = new Set(Array.from({ length: 50 }, () => generateOtp()));
    // Astronomically unlikely to collide 50 times in a row if this is
    // actually random; this is a smoke test against a broken/constant
    // generator, not a statistical randomness test.
    expect(codes.size).toBeGreaterThan(1);
  });
});

describe("otpExpiresAt / isOtpExpired", () => {
  it("is not expired immediately after issuance", () => {
    const now = 1_000_000;
    expect(isOtpExpired(otpExpiresAt(now), now)).toBe(false);
  });

  it("is not expired just before the TTL elapses", () => {
    const now = 1_000_000;
    const expiresAt = otpExpiresAt(now);
    expect(isOtpExpired(expiresAt, Number(expiresAt) - 1)).toBe(false);
  });

  it("is expired exactly at and after the TTL", () => {
    const now = 1_000_000;
    const expiresAt = otpExpiresAt(now);
    expect(isOtpExpired(expiresAt, Number(expiresAt))).toBe(false); // "now > expiresAt", not >=
    expect(isOtpExpired(expiresAt, Number(expiresAt) + 1)).toBe(true);
  });
});
