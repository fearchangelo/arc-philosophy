import { describe, expect, it } from "vitest";
import { displayNameOf, isAdmin, userIdOf } from "./authz.js";

describe("isAdmin", () => {
  it("is true when the Admins group is present as an array", () => {
    expect(isAdmin({ "cognito:groups": ["Admins"] })).toBe(true);
  });

  it("is true when the Admins group is present as a comma-joined string", () => {
    expect(isAdmin({ "cognito:groups": "Leaders,Admins" })).toBe(true);
  });

  it("is false with no groups claim", () => {
    expect(isAdmin({})).toBe(false);
  });

  it("is false when other groups are present but not Admins", () => {
    expect(isAdmin({ "cognito:groups": ["Leaders"] })).toBe(false);
  });
});

describe("userIdOf", () => {
  it("reads the sub claim", () => {
    expect(userIdOf({ sub: "user-123" })).toBe("user-123");
  });

  it("returns an empty string when sub is missing", () => {
    expect(userIdOf({})).toBe("");
  });
});

describe("displayNameOf", () => {
  it("prefers the given+family name from Google federation", () => {
    expect(displayNameOf({ given_name: "Alex", family_name: "Example", email: "f@x.com" })).toBe(
      "Alex Example",
    );
  });

  it("falls back to email when no name claims are present", () => {
    expect(displayNameOf({ email: "f@x.com" })).toBe("f@x.com");
  });

  it("falls back to a generic label for phone/OTP accounts with neither", () => {
    expect(displayNameOf({ sub: "abc" })).toBe("Member");
  });

  it("uses just the given name when family name is missing", () => {
    expect(displayNameOf({ given_name: "Alex" })).toBe("Alex");
  });
});
