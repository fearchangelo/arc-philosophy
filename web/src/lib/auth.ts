import { config } from "./config";

// Cognito Hosted UI, authorization-code + PKCE flow - required for a public
// SPA client (no client secret to hold). See docs/PLAN.md's Stack section
// for why this is Hosted UI rather than arc-personal-assistant's direct
// InitiateAuth (that flow needs 2 pre-created accounts; this product needs
// open Google-only self-service signup).

const VERIFIER_KEY = "philosophy.pkce_verifier";
const ID_TOKEN_KEY = "philosophy.id_token";
const ACCESS_TOKEN_KEY = "philosophy.access_token";

const redirectUri = `${window.location.origin}/callback`;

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
  sessionStorage.setItem(VERIFIER_KEY, verifier);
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
  clearTokens();
  const params = new URLSearchParams({
    client_id: config.userPoolClientId,
    logout_uri: redirectUri,
  });
  return `https://${config.cognitoDomain}/logout?${params.toString()}`;
}

export async function exchangeCodeForTokens(code: string): Promise<void> {
  const verifier = sessionStorage.getItem(VERIFIER_KEY);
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

  const tokens = (await response.json()) as { id_token: string; access_token: string };
  storeTokens(tokens.id_token, tokens.access_token);
  sessionStorage.removeItem(VERIFIER_KEY);
}

// Shared by both sign-in paths (Google's Hosted UI above, and
// phone-auth.ts's Cognito CUSTOM_AUTH flow) so there's one place that
// knows how tokens are persisted.
export function storeTokens(idToken: string, accessToken: string): void {
  sessionStorage.setItem(ID_TOKEN_KEY, idToken);
  sessionStorage.setItem(ACCESS_TOKEN_KEY, accessToken);
}

export function getIdToken(): string | null {
  return sessionStorage.getItem(ID_TOKEN_KEY);
}

export function clearTokens(): void {
  sessionStorage.removeItem(ID_TOKEN_KEY);
  sessionStorage.removeItem(ACCESS_TOKEN_KEY);
  sessionStorage.removeItem(VERIFIER_KEY);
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

// There is no refresh token here at all (neither sign-in path - Hosted UI
// above, or phone-auth.ts's CUSTOM_AUTH - requests/stores one), so an
// expired id/access token is unrecoverable: the only correct move is to
// drop it and send the user back through sign-in, rather than let every
// page independently render its own confused 401. api.ts's request()
// calls this the moment any API call comes back 401 - which, since every
// route that needs one is already gated by RequireAuth (so a *missing*
// token never reaches the API), only happens for a token that expired
// mid-session.
export function handleSessionExpired(): void {
  clearTokens();
  window.location.href = "/login?expired=1";
}

export interface Claims {
  sub: string;
  email?: string;
  "cognito:groups"?: string[];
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
