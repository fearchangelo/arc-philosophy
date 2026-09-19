// The single global Admin tier is a Cognito Group (see docs/PLAN.md's Auth
// section) - checked directly from the JWT, no DynamoDB lookup needed.
// Leader status is chapter-scoped and lives in DynamoDB instead (see
// chapters/repo.ts's Membership item), since it changes without requiring
// token reissuance.
export function isAdmin(claims: Record<string, unknown>): boolean {
  const groups = claims["cognito:groups"];
  if (Array.isArray(groups)) return groups.includes("Admins");
  if (typeof groups === "string") return groups.split(",").includes("Admins");
  return false;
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
