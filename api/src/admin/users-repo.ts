import {
  AdminAddUserToGroupCommand,
  AdminRemoveUserFromGroupCommand,
  CognitoIdentityProviderClient,
  ListUsersCommand,
  ListUsersInGroupCommand,
  type AttributeType,
} from "@aws-sdk/client-cognito-identity-provider";

const cognito = new CognitoIdentityProviderClient({});
const USER_POOL_ID = process.env.USER_POOL_ID ?? "";
const ADMINS_GROUP = "Admins";

export interface FoundUser {
  sub: string;
  email: string;
}

export interface AdminUserSummary {
  sub: string;
  email: string;
  displayName: string;
  isAdmin: boolean;
  createdAt: string;
}

function attr(attributes: AttributeType[] | undefined, name: string): string | undefined {
  return attributes?.find((a) => a.Name === name)?.Value;
}

// A phone/OTP account's "email" is a synthetic "<uuid>@phone.invalid"
// (start-phone-signin.ts - Cognito's UsernameAttributes: ["email"]
// requires *something* there), never a real address this person can be
// identified by - real-email accounts never have this suffix.
function isPlaceholderEmail(email: string | undefined): boolean {
  return !!email && email.endsWith("@phone.invalid");
}

// The real email, or "" for a synthetic placeholder - callers show "" as
// "—" rather than a meaningless uuid@phone.invalid string.
function realEmail(attributes: AttributeType[] | undefined): string {
  const email = attr(attributes, "email");
  return email && !isPlaceholderEmail(email) ? email : "";
}

function displayNameFromAttributes(attributes: AttributeType[] | undefined): string {
  const fullName = [attr(attributes, "given_name"), attr(attributes, "family_name")]
    .filter(Boolean)
    .join(" ");
  return fullName || realEmail(attributes) || attr(attributes, "phone_number") || "Member";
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

// Backs the admin-only User Management screen (AdminUsers.tsx) - every
// account in the pool (Google federation and phone/OTP alike), paginated
// via ListUsersCommand's PaginationToken since a pool can exceed the
// per-call max. isAdmin is resolved with one extra paginated call to
// ListUsersInGroupCommand rather than one AdminListGroupsForUser call per
// user, which would turn this into an N+1 the same way listChapters()
// used to be.
export async function listAllUsers(): Promise<AdminUserSummary[]> {
  const users: { Attributes?: AttributeType[]; UserCreateDate?: Date }[] = [];
  let paginationToken: string | undefined;
  do {
    const page = await cognito.send(
      new ListUsersCommand({ UserPoolId: USER_POOL_ID, PaginationToken: paginationToken }),
    );
    users.push(...(page.Users ?? []));
    paginationToken = page.PaginationToken;
  } while (paginationToken);

  const adminSubs = new Set<string>();
  let nextToken: string | undefined;
  do {
    const page = await cognito.send(
      new ListUsersInGroupCommand({ UserPoolId: USER_POOL_ID, GroupName: ADMINS_GROUP, NextToken: nextToken }),
    );
    for (const u of page.Users ?? []) {
      const sub = attr(u.Attributes, "sub");
      if (sub) adminSubs.add(sub);
    }
    nextToken = page.NextToken;
  } while (nextToken);

  return users
    .map((u) => {
      const sub = attr(u.Attributes, "sub") ?? "";
      return {
        sub,
        email: realEmail(u.Attributes),
        displayName: displayNameFromAttributes(u.Attributes),
        isAdmin: adminSubs.has(sub),
        createdAt: u.UserCreateDate?.toISOString() ?? "",
      };
    })
    .sort((a, b) => a.displayName.localeCompare(b.displayName));
}

// Resolves sub -> Cognito's own Username (not the same thing for a
// Google-federated account, which gets an opaque "Google_<id>" Username -
// AdminAddUserToGroupCommand/AdminRemoveUserFromGroupCommand need that
// Username, not the sub) before adding/removing the Admins group
// membership that is this app's single global Admin tier (see
// docs/PLAN.md's Stack section).
export async function setAdminStatus(sub: string, isAdmin: boolean): Promise<void> {
  const lookup = await cognito.send(
    new ListUsersCommand({ UserPoolId: USER_POOL_ID, Filter: `sub = "${sub}"`, Limit: 1 }),
  );
  const username = lookup.Users?.[0]?.Username;
  if (!username) throw new Error(`No Cognito user found for sub ${sub}`);

  if (isAdmin) {
    await cognito.send(
      new AdminAddUserToGroupCommand({ UserPoolId: USER_POOL_ID, Username: username, GroupName: ADMINS_GROUP }),
    );
  } else {
    await cognito.send(
      new AdminRemoveUserFromGroupCommand({
        UserPoolId: USER_POOL_ID,
        Username: username,
        GroupName: ADMINS_GROUP,
      }),
    );
  }
}
