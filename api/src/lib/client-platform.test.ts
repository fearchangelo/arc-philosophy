import { describe, expect, it } from "vitest";
import { clientPlatformOf } from "./client-platform.js";

describe("clientPlatformOf", () => {
  it.each([
    ["capacitor://localhost", "ios"],
    ["https://localhost", "android"],
    ["https://app.practicalphilosophy.club", "web"],
    ["http://localhost:5173", "web"],
  ])("maps origin %s to %s", (origin, platform) => {
    expect(clientPlatformOf({ origin })).toBe(platform);
  });

  it("treats a request with no Origin as the web app", () => {
    expect(clientPlatformOf(undefined)).toBe("web");
  });
});
