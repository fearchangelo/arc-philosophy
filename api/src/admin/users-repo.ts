import {
  AdminAddUserToGroupCommand,
  AdminDeleteUserCommand,
  AdminRemoveUserFromGroupCommand,
  CognitoIdentityProviderClient,
  ListUsersCommand,
  ListUsersInGroupCommand,
  type AttributeType,
} from "@aws-sdk/client-cognito-identity-provider";
import { listMemberships } from "../chapters/membership-repo.js";
import { getProfile } from "../profile/repo.js";
import type { ClientPlatform } from "../lib/client-platform.js";

const cognito = new CognitoIdentityProviderClient({});
const USER_POOL_ID = process.env.USER_POOL_ID ?? "";
const ADMINS_GROUP = "Admins";

export interface FoundUser {
  sub: string;
  email: string;
}

export interface AdminUserSummary {
  sub: string;
  /** Prefers the self-reported UserProfile.email (the only place a
   *  phone/OTP account's real email lives - see realEmail below) over
   *  Cognito's own "email" attribute. */
  email: string;
  /** From Cognito's "phone_number" attribute - "" for a Google-federated
   *  account, which never has one. Never self-reported/editable. */
  phone: string;
  displayName: string;
  /** Prefers the self-reported UserProfile.profilePictureUrl (same
   *  precedence as displayName/email above) over Cognito's "picture"
   *  attribute (Google federation only - see authz.ts's pictureOf, the
   *  JWT-claims equivalent of this same fallback). null, not "", for a
   *  phone/OTP account that's never set one. */
  profilePictureUrl: string | null;
  isAdmin: boolean;
  isLeader: boolean;
  /** Set via PUT /admin/users/{sub}/test-new-user - see UserProfile.
   *  testNewUser's comment for what turning it on actually does. */
  testNewUser: boolean;
  createdAt: string;
  /** Android / iOS / web app - null if never recorded. */
  signUpPlatform: ClientPlatform | null;
  /** Every chapter this account has a Membership row in - empty for a
   *  signed-up user who's never joined one. Used by the User Management
   *  screen's Chapter/Country filters (country is derived client-side by
   *  cross-referencing GET /chapters, not duplicated here). */
  chapterIds: string[];
  /** The subset of chapterIds this account leads - lets the User
   *  Management screen's profile modal split "Chapters" into Leader vs.
   *  Member sections instead of one flat list. */
  leaderChapterIds: string[];
  /** Summed across every chapter's Membership.meetingsAttended - a
   *  network-wide total, not per-chapter. */
  meetingsAttended: number;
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

function phoneNumber(attributes: AttributeType[] | undefined): string {
  return attr(attributes, "phone_number") ?? "";
}

function displayNameFromAttributes(attributes: AttributeType[] | undefined): string {
  const fullName = [attr(attributes, "given_name"), attr(attributes, "family_name")]
    .filter(Boolean)
    .join(" ");
  return fullName || realEmail(attributes) || attr(attributes, "phone_number") || "Member";
}

// A user's human-readable identity by `sub`, for the Audit Log
// (handler.ts's GET /admin/audit-log) - same precedence as listAllUsers:
// the self-reported UserProfile first (the only home of a phone/OTP
// account's real name/email), then Cognito's own attributes. undefined
// for a sub that no longer exists anywhere (e.g. a deleted account).
export async function describeUser(
  sub: string,
): Promise<{ email: string; displayName: string } | undefined> {
  const [profile, result] = await Promise.all([
    getProfile(sub),
    cognito.send(
      new ListUsersCommand({ UserPoolId: USER_POOL_ID, Filter: `sub = "${sub}"`, Limit: 1 }),
    ),
  ]);
  const attributes = result.Users?.[0]?.Attributes;
  if (!profile && !attributes) return undefined;
  return {
    email: profile?.email || realEmail(attributes) || attr(attributes, "phone_number") || "",
    displayName: profile?.displayName || displayNameFromAttributes(attributes),
  };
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

  const adminSubs = await listAdminSubs();
  const summaries = await Promise.all(users.map((u) => toSummary(u, adminSubs)));
  return summaries.sort((a, b) => a.displayName.localeCompare(b.displayName));
}

// One account's summary, same shape as a listAllUsers row - the Admin
// member detail view (handler.ts's GET /admin/users/{sub}). undefined for
// a sub with no Cognito account (deleted, or a seeded fake member).
export async function getUserSummary(sub: string): Promise<AdminUserSummary | undefined> {
  const result = await cognito.send(
    new ListUsersCommand({ UserPoolId: USER_POOL_ID, Filter: `sub = "${sub}"`, Limit: 1 }),
  );
  const user = result.Users?.[0];
  if (!user) return undefined;
  return toSummary(user, await listAdminSubs());
}

// When Cognito created this account - just the one lookup, without
// getUserSummary's Admins-group listing.
export async function getUserCreatedAt(sub: string): Promise<Date | undefined> {
  const result = await cognito.send(
    new ListUsersCommand({ UserPoolId: USER_POOL_ID, Filter: `sub = "${sub}"`, Limit: 1 }),
  );
  return result.Users?.[0]?.UserCreateDate;
}

// isAdmin is resolved with one paginated ListUsersInGroupCommand rather
// than one AdminListGroupsForUser call per user, which would turn
// listAllUsers into an N+1 the same way listChapters() used to be.
async function listAdminSubs(): Promise<Set<string>> {
  const adminSubs = new Set<string>();
  let nextToken: string | undefined;
  do {
    const page = await cognito.send(
      new ListUsersInGroupCommand({
        UserPoolId: USER_POOL_ID,
        GroupName: ADMINS_GROUP,
        NextToken: nextToken,
      }),
    );
    for (const u of page.Users ?? []) {
      const sub = attr(u.Attributes, "sub");
      if (sub) adminSubs.add(sub);
    }
    nextToken = page.NextToken;
  } while (nextToken);
  return adminSubs;
}

// One GSI2 query (memberships) + one GetItem (profile) per user - fine
// at this screen's current scale (a handful to low dozens of real
// accounts, admin-only and not on any hot path), same reasoning as
// findUserByEmail's per-appointment lookup. Revisit if the user base
// grows enough to make this slow. The profile lookup matters
// specifically for a phone/OTP account: its real name/email (collected
// at registration - see handler.ts's PUT /me/profile) live only in our
// own UserProfile record, never in Cognito attributes.
async function toSummary(
  u: { Attributes?: AttributeType[]; UserCreateDate?: Date },
  adminSubs: Set<string>,
): Promise<AdminUserSummary> {
  const sub = attr(u.Attributes, "sub") ?? "";
  const [memberships, savedProfile] = await Promise.all([
    sub ? listMemberships(sub) : Promise.resolve([]),
    sub ? getProfile(sub) : Promise.resolve(undefined),
  ]);
  return {
    sub,
    email: savedProfile?.email || realEmail(u.Attributes),
    phone: phoneNumber(u.Attributes),
    displayName: savedProfile?.displayName || displayNameFromAttributes(u.Attributes),
    profilePictureUrl: savedProfile?.profilePictureUrl || attr(u.Attributes, "picture") || null,
    isAdmin: adminSubs.has(sub),
    isLeader: memberships.some((m) => m.role === "leader"),
    testNewUser: savedProfile?.testNewUser ?? false,
    createdAt: u.UserCreateDate?.toISOString() ?? "",
    signUpPlatform: savedProfile?.signUpPlatform ?? null,
    chapterIds: memberships.map((m) => m.chapterId),
    leaderChapterIds: memberships.filter((m) => m.role === "leader").map((m) => m.chapterId),
    meetingsAttended: memberships.reduce((sum, m) => sum + (m.meetingsAttended ?? 0), 0),
  };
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
      new AdminAddUserToGroupCommand({
        UserPoolId: USER_POOL_ID,
        Username: username,
        GroupName: ADMINS_GROUP,
      }),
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

// Deletes the sign-in account itself (privacy/personal-data.ts's account
// deletion) - the last step, after the app's own data about them is gone.
// A sub with no Cognito account (already deleted, or a seeded fake
// member) is not an error: there's simply nothing left to remove.
export async function deleteCognitoUser(sub: string): Promise<void> {
  const lookup = await cognito.send(
    new ListUsersCommand({ UserPoolId: USER_POOL_ID, Filter: `sub = "${sub}"`, Limit: 1 }),
  );
  const username = lookup.Users?.[0]?.Username;
  if (!username) return;
  await cognito.send(new AdminDeleteUserCommand({ UserPoolId: USER_POOL_ID, Username: username }));
}
