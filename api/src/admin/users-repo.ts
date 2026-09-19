import { CognitoIdentityProviderClient, ListUsersCommand } from "@aws-sdk/client-cognito-identity-provider";

const cognito = new CognitoIdentityProviderClient({});
const USER_POOL_ID = process.env.USER_POOL_ID ?? "";

export interface FoundUser {
  sub: string;
  email: string;
}

// Lets an Admin appoint a Leader by email instead of by raw Cognito `sub` -
// see docs/SPEC.md's Roles & Permissions. Cognito's ListUsers filter syntax
// only supports exact-match on a handful of attributes; email is one of
// them and is unique per user in this pool (signInAliases.email), so this
// returns at most one match.
export async function findUserByEmail(email: string): Promise<FoundUser | undefined> {
  const result = await cognito.send(
    new ListUsersCommand({
      UserPoolId: USER_POOL_ID,
      Filter: `email = "${email}"`,
      Limit: 1,
    }),
  );
  const user = result.Users?.[0];
  if (!user) return undefined;

  const sub = user.Attributes?.find((a) => a.Name === "sub")?.Value;
  const foundEmail = user.Attributes?.find((a) => a.Name === "email")?.Value;
  if (!sub || !foundEmail) return undefined;

  return { sub, email: foundEmail };
}
