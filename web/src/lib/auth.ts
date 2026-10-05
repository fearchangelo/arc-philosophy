import { config } from "./config";
import { isNativeApp, NATIVE_CALLBACK_URL } from "./platform";

// Cognito Hosted UI, authorization-code + PKCE flow - required for a public
// SPA client (no client secret to hold). See docs/PLAN.md's Stack section
// for why this is Hosted UI rather than arc-personal-assistant's direct
// InitiateAuth (that flow needs 2 pre-created accounts; this product needs
// open Google-only self-service signup).

// Where a signed-out visitor lands: the email form, with Google sign-in
// underneath (EmailLogin.tsx). Login.tsx's chooser still lives at /login.
export const SIGN_IN_PATH = "/login/email";

const VERIFIER_KEY = "philosophy.pkce_verifier";
const ID_TOKEN_KEY = "philosophy.id_token";
const ACCESS_TOKEN_KEY = "philosophy.access_token";
const REFRESH_TOKEN_KEY = "philosophy.refresh_token";

// Tokens live in localStorage, not sessionStorage, so a session survives
// closing the tab: the id/access tokens last 1 hour, and the 30-day
// refresh token (infra/lib/constructs/auth.ts's refreshTokenValidity)
// renews them quietly - see refreshTokens below. A user only signs in
// again after 30 days, after signing out, or if their session is revoked.
// Every access is wrapped: storage can throw outright (some private
// modes, blocked site data), and a session that can't persist should
// just behave like a signed-out one, not crash the app.
function readToken(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeToken(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Not persisted - this session ends with the page instead.
  }
}

function removeToken(key: string): void {
  try {
    localStorage.removeItem(key);
  } catch {
    // Nothing stored to remove.
  }
}

// One-time carry-over for anyone already signed in when tokens moved from
// sessionStorage to localStorage - without it, that deploy would have
// signed everyone out once. Harmless (a no-op) after that.
try {
  for (const key of [ID_TOKEN_KEY, ACCESS_TOKEN_KEY]) {
    const legacy = sessionStorage.getItem(key);
    if (legacy) {
      if (!readToken(key)) writeToken(key, legacy);
      sessionStorage.removeItem(key);
    }
  }
} catch {
  // Storage unavailable - nothing to migrate.
}

// The app (mobile/) gets the sign-in result back through its URL scheme -
// see platform.ts's NATIVE_CALLBACK_URL and native.ts's appUrlOpen handler.
const redirectUri = isNativeApp ? NATIVE_CALLBACK_URL : `${window.location.origin}/callback`;

// The PKCE verifier has to survive the round trip through Google. In a
// browser that's the same tab (sessionStorage); the app leaves for the
// system browser and Android may even restart it meanwhile, so it uses
// localStorage there.
function verifierStore(): Storage {
  return isNativeApp ? localStorage : sessionStorage;
}

function base64UrlEncode(bytes: ArrayBuffer): string {
  const binary = String.fromCharCode(...new Uint8Array(bytes));
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function randomVerifier(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return base64UrlEncode(bytes.buffer);
}

async function challengeFor(verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  return base64UrlEncode(digest);
}

export async function buildLoginUrl(): Promise<string> {
  const verifier = randomVerifier();
  verifierStore().setItem(VERIFIER_KEY, verifier);
  const challenge = await challengeFor(verifier);

  const params = new URLSearchParams({
    response_type: "code",
    client_id: config.userPoolClientId,
    redirect_uri: redirectUri,
    scope: "openid email profile",
    identity_provider: "Google",
    code_challenge: challenge,
    code_challenge_method: "S256",
  });
  return `https://${config.cognitoDomain}/oauth2/authorize?${params.toString()}`;
}

export function logoutUrl(): string {
  // Revokes the 30-day refresh token server-side (EnableTokenRevocation is
  // on for this client) so a copy of it left anywhere stops working too.
  // Fire-and-forget: `keepalive` lets it finish while the page navigates
  // to Cognito's /logout, and a failure mustn't block signing out.
  const refreshToken = readToken(REFRESH_TOKEN_KEY);
  if (refreshToken) {
    fetch(cognitoEndpoint(), {
      method: "POST",
      keepalive: true,
      headers: {
        "content-type": "application/x-amz-json-1.1",
        "x-amz-target": "AWSCognitoIdentityProviderService.RevokeToken",
      },
      body: JSON.stringify({ ClientId: config.userPoolClientId, Token: refreshToken }),
    }).catch(() => {});
  }
  clearTokens();
  // The app just returns to its own sign-in screen - sending its web view
  // to Cognito's hosted /logout page would leave the app.
  if (isNativeApp) return SIGN_IN_PATH;
  const params = new URLSearchParams({
    client_id: config.userPoolClientId,
    logout_uri: redirectUri,
  });
  return `https://${config.cognitoDomain}/logout?${params.toString()}`;
}

export async function exchangeCodeForTokens(code: string): Promise<void> {
  const verifier = verifierStore().getItem(VERIFIER_KEY);
  if (!verifier) throw new Error("Missing PKCE verifier - login flow was not started here");

  const response = await fetch(`https://${config.cognitoDomain}/oauth2/token`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      client_id: config.userPoolClientId,
      code,
      redirect_uri: redirectUri,
      code_verifier: verifier,
    }),
  });
  if (!response.ok) throw new Error(`Token exchange failed: ${response.status}`);

  const tokens = (await response.json()) as {
    id_token: string;
    access_token: string;
    refresh_token?: string;
  };
  storeTokens(tokens.id_token, tokens.access_token, tokens.refresh_token);
  verifierStore().removeItem(VERIFIER_KEY);
}

// Shared by every sign-in path (Google's Hosted UI above, email-auth.ts,
// phone-auth.ts) so there's one place that knows how tokens are
// persisted. `refreshToken` is omitted on a refresh - Cognito doesn't
// rotate it - so the one already stored is kept.
export function storeTokens(idToken: string, accessToken: string, refreshToken?: string): void {
  writeToken(ID_TOKEN_KEY, idToken);
  writeToken(ACCESS_TOKEN_KEY, accessToken);
  if (refreshToken) writeToken(REFRESH_TOKEN_KEY, refreshToken);
}

// The stored id token, possibly expired - fine for "is someone signed
// in?" checks and display/role decoding. Anything that sends it to the
// API goes through getFreshIdToken instead.
export function getIdToken(): string | null {
  return readToken(ID_TOKEN_KEY);
}

export function clearTokens(): void {
  removeToken(ID_TOKEN_KEY);
  removeToken(ACCESS_TOKEN_KEY);
  removeToken(REFRESH_TOKEN_KEY);
  try {
    verifierStore().removeItem(VERIFIER_KEY);
  } catch {
    // Storage unavailable - nothing to clear.
  }
}

const cognitoEndpoint = () => `https://cognito-idp.${config.region}.amazonaws.com/`;

// Renew a minute early, so a token can't expire between this check and
// API Gateway's.
const EXPIRY_SKEW_MS = 60_000;

function expiresSoon(idToken: string): boolean {
  try {
    const payload = JSON.parse(
      atob(idToken.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")),
    ) as { exp?: number };
    return !payload.exp || payload.exp * 1000 - Date.now() < EXPIRY_SKEW_MS;
  } catch {
    return true;
  }
}

let refreshInFlight: Promise<boolean> | null = null;

// Swaps the stored refresh token for a new id/access token pair via
// Cognito's REFRESH_TOKEN_AUTH (ALLOW_REFRESH_TOKEN_AUTH on the client).
// Works for every sign-in path - Hosted UI, email and phone tokens all
// come from the same app client. Resolves false when there's no refresh
// token or Cognito rejects it (expired after 30 days, revoked, user
// deleted) - the session is genuinely over. A network failure throws
// instead, so being offline doesn't sign anyone out. Concurrent callers
// share one request: a page firing several API calls at once mustn't
// fan out several refreshes.
export function refreshTokens(): Promise<boolean> {
  if (!refreshInFlight) {
    refreshInFlight = (async () => {
      const refreshToken = readToken(REFRESH_TOKEN_KEY);
      if (!refreshToken) return false;
      const response = await fetch(cognitoEndpoint(), {
        method: "POST",
        headers: {
          "content-type": "application/x-amz-json-1.1",
          "x-amz-target": "AWSCognitoIdentityProviderService.InitiateAuth",
        },
        body: JSON.stringify({
          AuthFlow: "REFRESH_TOKEN_AUTH",
          ClientId: config.userPoolClientId,
          AuthParameters: { REFRESH_TOKEN: refreshToken },
        }),
      });
      if (!response.ok) return false;
      const data = (await response.json()) as {
        AuthenticationResult?: { IdToken: string; AccessToken: string };
      };
      if (!data.AuthenticationResult) return false;
      storeTokens(data.AuthenticationResult.IdToken, data.AuthenticationResult.AccessToken);
      return true;
    })().finally(() => {
      refreshInFlight = null;
    });
  }
  return refreshInFlight;
}

// The id token to send to the API - renewed first if it's expired or
// about to be. Returns the stored (stale) token if renewing isn't
// possible; the API then 401s and api.ts's request() ends the session.
export async function getFreshIdToken(): Promise<string | null> {
  const token = getIdToken();
  if (token && expiresSoon(token) && readToken(REFRESH_TOKEN_KEY)) {
    await refreshTokens().catch(() => false);
  }
  return getIdToken();
}

export function hasRefreshToken(): boolean {
  return Boolean(readToken(REFRESH_TOKEN_KEY));
}

const POST_LOGIN_CHAPTER_KEY = "philosophy.post_login_chapter";

// Set right before a signed-out visitor browsing a specific group's page
// heads off to sign in/sign up (ChapterChat.tsx's public gate,
// MeetingDetail.tsx's) - survives the full Cognito Hosted UI round-trip
// since sessionStorage is same-origin/same-tab, unlike a query param that
// Cognito's own redirect chain doesn't carry through. Callback.tsx reads
// it once, for a brand-new signup only (see its own comment), to land
// them back on that group instead of the generic new-member flow.
export function setPostLoginChapter(chapterId: string): void {
  sessionStorage.setItem(POST_LOGIN_CHAPTER_KEY, chapterId);
}

export function consumePostLoginChapter(): string | null {
  const chapterId = sessionStorage.getItem(POST_LOGIN_CHAPTER_KEY);
  sessionStorage.removeItem(POST_LOGIN_CHAPTER_KEY);
  return chapterId;
}

// The session is over for good - no refresh token, or Cognito refused it
// (30 days up, revoked, account deleted): drop everything and send the
// user back through sign-in, rather than let every page independently
// render its own confused 401. api.ts's request() calls this once a 401
// survives a refresh attempt.
export function handleSessionExpired(): void {
  clearTokens();
  window.location.href = `${SIGN_IN_PATH}?expired=1`;
}

export interface Claims {
  sub: string;
  email?: string;
  "cognito:groups"?: string[];
  /** Set for a federated sign-in - Google's shows providerName "Google". */
  identities?: Array<{ providerName?: string }>;
}

// Signed in with Google: the account came with a name and photo from
// Google, so Home's "Set up your profile" step is already done for it.
export function isGoogleAccount(claims: Claims): boolean {
  return Boolean(claims.identities?.some((i) => i.providerName === "Google"));
}

// Decoded for display/role-gating in the UI only - never trusted as
// authorization on its own. The API re-validates the token's signature via
// the API Gateway JWT authorizer on every request (see
// infra/lib/constructs/api.ts). A well-formed-but-expired/invalid token
// decodes fine here (only its signature is bad, which this never checks)
// and gets caught downstream by api.ts's 401 handling instead - this
// try/catch is only for a token too corrupted to even parse as JSON
// (guards TopNav, which calls this synchronously on every render: an
// uncaught throw there took the whole app down via ErrorBoundary instead
// of the same clean session-expired redirect a bad-signature token gets).
export function decodeClaims(idToken: string): Claims {
  try {
    const payload = idToken.split(".")[1];
    return JSON.parse(atob(payload.replace(/-/g, "+").replace(/_/g, "/"))) as Claims;
  } catch {
    handleSessionExpired();
    throw new Error("Invalid session");
  }
}

export function isAdmin(claims: Claims): boolean {
  return Boolean(claims["cognito:groups"]?.includes("Admins"));
}

// Shared by every sign-in path that can land a genuinely brand-new account
// with no display name yet (phone/OTP and email+password both create a
// Cognito user with no given_name/family_name claim, unlike Google
// federation) - PhoneLogin.tsx and EmailLogin.tsx both call this the
// moment they have a valid session. Routes a real first-time signup (no
// groups yet either) into the full "Get Started" onboarding (Home.tsx's
// checklist starts at /profile?onboarding=1); a returning account that
// simply never set a name, but already has real groups/meetings, gets the
// older, gentler nudge instead (Profile.tsx's showWelcome).
export async function navigateAfterSignIn(navigate: (path: string) => void): Promise<void> {
  // Imported lazily to avoid a circular import (api.ts imports this file
  // for getIdToken/handleSessionExpired).
  const { api } = await import("./api");
  const profile = await api.getMyProfile().catch(() => null);
  const needsName = Boolean(profile && !profile.hasCustomDisplayName);
  if (!needsName) {
    navigate("/");
    return;
  }
  const memberships = await api.getMyMemberships().catch(() => []);
  navigate(memberships.length === 0 ? "/profile?onboarding=1" : "/profile?welcome=1");
}
