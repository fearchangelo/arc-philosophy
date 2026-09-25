import { describe, expect, it, vi, beforeEach } from "vitest";
import type { APIGatewayProxyEventV2WithJWTAuthorizer } from "aws-lambda";

const verify = vi.fn();
vi.mock("aws-jwt-verify", () => ({
  CognitoJwtVerifier: { create: () => ({ verify }) },
}));

process.env.USER_POOL_ID = "pool1";
process.env.USER_POOL_CLIENT_IDS = "client1,client2";

const { optionalClaims } = await import("./optional-claims.js");

function makeEvent(opts: {
  authorizerClaims?: Record<string, unknown>;
  authorization?: string;
}): APIGatewayProxyEventV2WithJWTAuthorizer {
  return {
    headers: opts.authorization ? { authorization: opts.authorization } : {},
    requestContext: opts.authorizerClaims
      ? { authorizer: { jwt: { claims: opts.authorizerClaims, scopes: null } } }
      : {},
  } as unknown as APIGatewayProxyEventV2WithJWTAuthorizer;
}

beforeEach(() => {
  verify.mockReset();
});

describe("optionalClaims", () => {
  it("returns claims API Gateway already attached, without touching the verifier", async () => {
    const event = makeEvent({ authorizerClaims: { sub: "u1" } });
    await expect(optionalClaims(event)).resolves.toEqual({ sub: "u1" });
    expect(verify).not.toHaveBeenCalled();
  });

  it("returns {} for a request with no authorizer and no Bearer token", async () => {
    const event = makeEvent({});
    await expect(optionalClaims(event)).resolves.toEqual({});
    expect(verify).not.toHaveBeenCalled();
  });

  it("verifies a Bearer token on an unattached (public) route and returns its claims", async () => {
    verify.mockResolvedValue({ sub: "u2" });
    const event = makeEvent({ authorization: "Bearer abc.def.ghi" });
    await expect(optionalClaims(event)).resolves.toEqual({ sub: "u2" });
    expect(verify).toHaveBeenCalledWith("abc.def.ghi");
  });

  it("falls back to {} for an invalid/expired token instead of throwing", async () => {
    verify.mockRejectedValue(new Error("expired"));
    const event = makeEvent({ authorization: "Bearer bad" });
    await expect(optionalClaims(event)).resolves.toEqual({});
  });
});
