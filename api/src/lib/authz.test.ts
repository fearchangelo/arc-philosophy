import { describe, expect, it } from "vitest";
import { isAdmin, userIdOf } from "./authz.js";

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
