import { describe, expect, it } from "vitest";
import { decide } from "./define-challenge.js";

function round(result: boolean) {
  return { challengeName: "CUSTOM_CHALLENGE" as const, challengeResult: result };
}

describe("decide", () => {
  it("issues the first challenge when there's no session history", () => {
    expect(decide([])).toEqual({
      challengeName: "CUSTOM_CHALLENGE",
      issueTokens: false,
      failAuthentication: false,
    });
  });

  it("issues tokens once the most recent round succeeded", () => {
    expect(decide([round(true)])).toEqual({ issueTokens: true, failAuthentication: false });
  });

  it("issues tokens after failed rounds followed by a success", () => {
    expect(decide([round(false), round(true)])).toEqual({
      issueTokens: true,
      failAuthentication: false,
    });
  });

  it("issues another challenge after a wrong code, while attempts remain", () => {
    expect(decide([round(false)])).toEqual({
      challengeName: "CUSTOM_CHALLENGE",
      issueTokens: false,
      failAuthentication: false,
    });
    expect(decide([round(false), round(false)])).toEqual({
      challengeName: "CUSTOM_CHALLENGE",
      issueTokens: false,
      failAuthentication: false,
    });
  });

  it("fails authentication once the attempt cap is reached without success", () => {
    expect(decide([round(false), round(false), round(false)])).toEqual({
      issueTokens: false,
      failAuthentication: true,
    });
  });
});
