import { describe, expect, it } from "vitest";
import { displayNameOf, isAdmin, pictureOf, userIdOf } from "./authz.js";

describe("isAdmin", () => {
  it("is true when the Admins group is present as a real array (the raw ID token's own shape)", () => {
    expect(isAdmin({ "cognito:groups": ["Admins"] })).toBe(true);
  });

  // What API Gateway's HTTP API JWT authorizer actually hands the Lambda -
  // confirmed via CloudWatch logs against the real deployed API, not
  // assumed: Go's default %v formatting of a []string, not JSON and not
  // comma-separated. This is the format that matters in production; the
  // plain-array case above only matters for code (like the frontend) that
  // decodes the raw JWT itself.
  it("is true when the Admins group is present in API Gateway's Go-stringified single-group format", () => {
    expect(isAdmin({ "cognito:groups": "[Admins]" })).toBe(true);
  });

  it("is true when the Admins group is present alongside others in that same format", () => {
    expect(isAdmin({ "cognito:groups": "[Admins ca-central-1_EXAMPLE01_Google]" })).toBe(true);
  });

  it("is true regardless of where Admins falls in a multi-group stringified list", () => {
    expect(isAdmin({ "cognito:groups": "[SomeGroup Admins OtherGroup]" })).toBe(true);
  });

  it("is false with no groups claim", () => {
    expect(isAdmin({})).toBe(false);
  });

  it("is false when other groups are present but not Admins, as an array", () => {
    expect(isAdmin({ "cognito:groups": ["Leaders"] })).toBe(false);
  });

  it("is false when other groups are present but not Admins, in the stringified format", () => {
    expect(isAdmin({ "cognito:groups": "[Leaders]" })).toBe(false);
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

describe("pictureOf", () => {
  it("reads the picture claim from Google federation", () => {
    expect(pictureOf({ picture: "https://lh3.googleusercontent.com/a/abc" })).toBe(
      "https://lh3.googleusercontent.com/a/abc",
    );
  });

  it("returns null for phone/OTP accounts with no picture claim", () => {
    expect(pictureOf({ sub: "abc" })).toBeNull();
  });
});
