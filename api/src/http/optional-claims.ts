import { CognitoJwtVerifier } from "aws-jwt-verify";
import type { APIGatewayProxyEventV2WithJWTAuthorizer } from "aws-lambda";

// infra/lib/constructs/api.ts's publicRoutes (browsing a group/meeting
// page signed-out) have no Cognito authorizer attached at all, so API
// Gateway never populates event.requestContext.authorizer for them - not
// even when the caller *did* send a valid Bearer token. Left unhandled,
// every request to those routes looks fully anonymous, which silently
// broke per-caller personalization on them (GET .../meetings' `rsvped`
// field came back false for everyone, regardless of who called it or
// what they'd actually RSVP'd to - matching claims never appeared, so
// userIdOf(claims) was always ""). This reproduces just enough of what
// the authorizer would have done, best-effort: a present-and-valid
// token yields real claims, anything else (missing, expired, malformed)
// falls back to anonymous rather than erroring, since these routes must
// stay reachable signed-out.
// Built lazily (not at module load) so importing this file - e.g. via
// handler.ts in tests that never hit a route without an attached
// authorizer - doesn't require USER_POOL_ID/USER_POOL_CLIENT_IDS to be set.
let verifier: ReturnType<typeof CognitoJwtVerifier.create> | undefined;

function getVerifier() {
  verifier ??= CognitoJwtVerifier.create({
    userPoolId: process.env.USER_POOL_ID!,
    tokenUse: "id",
    clientId: (process.env.USER_POOL_CLIENT_IDS ?? "").split(",").filter(Boolean),
  });
  return verifier;
}

export async function optionalClaims(
  event: APIGatewayProxyEventV2WithJWTAuthorizer,
): Promise<Record<string, unknown>> {
  const attached = event.requestContext.authorizer?.jwt.claims;
  if (attached) return attached;

  const header = event.headers.authorization ?? event.headers.Authorization;
  if (!header) return {};
  const token = header.replace(/^Bearer\s+/i, "");
  try {
    return (await getVerifier().verify(token)) as unknown as Record<string, unknown>;
  } catch {
    return {};
  }
}
