// The single global Admin tier is a Cognito Group (see docs/PLAN.md's Auth
// section) - checked directly from the JWT, no DynamoDB lookup needed.
// Leader status is chapter-scoped and lives in DynamoDB instead (see
// chapters/repo.ts's Membership item), since it changes without requiring
// token reissuance.
//
// The raw ID token encodes cognito:groups as a proper JSON array, but API
// Gateway's HTTP API JWT authorizer does NOT hand the Lambda that array -
// it re-stringifies every non-scalar claim into Go's default %v format
// before putting it in event.requestContext.authorizer.jwt.claims:
// "[Admins SomeOtherGroup]" (square brackets, SPACE-separated, no commas,
// no quotes - confirmed via CloudWatch logs, where the sibling `identities`
// claim came through as "[map[dateCreated:... providerName:Google ...]]",
// unmistakably Go's fmt.Sprintf("%v", ...) on a slice/map, not JSON). This
// silently broke every admin check server-side since the feature was
// added: the frontend's own isAdmin() (web/src/lib/auth.ts) decodes the
// raw token directly and was never affected, which is why the Admin badge
// always rendered correctly while every backend admin action 403'd.
export function isAdmin(claims: Record<string, unknown>): boolean {
  return parseGroups(claims["cognito:groups"]).includes("Admins");
}

function parseGroups(value: unknown): string[] {
  if (Array.isArray(value)) return value as string[];
  if (typeof value !== "string") return [];
  const trimmed = value.startsWith("[") && value.endsWith("]") ? value.slice(1, -1) : value;
  if (!trimmed) return [];
  return trimmed.split(/\s+/);
}

export function userIdOf(claims: Record<string, unknown>): string {
  return (claims.sub as string | undefined) ?? "";
}

// Google-authenticated users have given_name/family_name/email from
// federation; phone/OTP accounts (start-phone-signin.ts) have none of
// that, only phone_number as their Username - "Member" is the fallback
// for that case, not a broken lookup.
export function displayNameOf(claims: Record<string, unknown>): string {
  const givenName = claims.given_name as string | undefined;
  const familyName = claims.family_name as string | undefined;
  const fullName = [givenName, familyName].filter(Boolean).join(" ");
  if (fullName) return fullName;

  const email = claims.email as string | undefined;
  if (email) return email;

  return "Member";
}

// Google federation maps GOOGLE_PICTURE onto the standard `picture` claim
// (infra/lib/constructs/auth.ts) - phone/OTP accounts have no such claim.
// Used the same way as displayNameOf: only as a fallback for a user who
// hasn't set their own photo in Profile.tsx, so a brand-new Google sign-in
// shows their real avatar everywhere instead of a bare initial.
export function pictureOf(claims: Record<string, unknown>): string | null {
  return (claims.picture as string | undefined) || null;
}

// How this account signs in - Google federation is the only path that
// sets the `identities` claim (Go-%v-stringified by API Gateway, see
// above, so matched as text); phone/OTP accounts carry phone_number;
// anything else is an email sign-in.
export function signInMethodOf(claims: Record<string, unknown>): "google" | "phone" | "email" {
  if (String(claims.identities ?? "").includes("Google")) return "google";
  if (phoneOf(claims)) return "phone";
  return "email";
}

// A phone/OTP account's Cognito Username (start-phone-signin.ts) - null
// for a Google-federated account, which never has this claim.
export function phoneOf(claims: Record<string, unknown>): string | null {
  return (claims.phone_number as string | undefined) || null;
}
