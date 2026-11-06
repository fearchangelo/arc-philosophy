import { describe, expect, it } from "vitest";
import { isValidE164 } from "./phone.js";

describe("isValidE164", () => {
  it("accepts well-formed E.164 numbers", () => {
    expect(isValidE164("+14155552671")).toBe(true); // US
    expect(isValidE164("+5511900000000")).toBe(true); // Brazil
    expect(isValidE164("+447911123456")).toBe(true); // UK
  });

  it("rejects numbers missing the leading +", () => {
    expect(isValidE164("14155552671")).toBe(false);
  });

  it("rejects numbers with formatting characters", () => {
    expect(isValidE164("+1 (415) 555-2671")).toBe(false);
    expect(isValidE164("+1-415-555-2671")).toBe(false);
  });

  it("rejects a leading zero after the +", () => {
    expect(isValidE164("+0123456789")).toBe(false);
  });

  it("rejects empty and absurdly short/long input", () => {
    expect(isValidE164("")).toBe(false);
    expect(isValidE164("+1")).toBe(false);
    expect(isValidE164(`+${"1".repeat(20)}`)).toBe(false);
  });
});
